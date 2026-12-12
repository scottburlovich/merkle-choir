package ingest

import (
	"context"
	"crypto/sha256"
	"crypto/x509"
	"errors"
	"fmt"
	"net/http"
	"time"

	ct "github.com/google/certificate-transparency-go"
	"github.com/google/certificate-transparency-go/client"
	"github.com/google/certificate-transparency-go/jsonclient"
	cttls "github.com/google/certificate-transparency-go/tls"
)

// RFC6962Config configures a classic get-entries log source.
type RFC6962Config struct {
	Name         string
	URL          string
	PublicKeyDER []byte
	UserAgent    string
	MaxLag       int64
	PollInterval time.Duration
	BatchSize    int64
	CAs          CAMapper
	// Backoff bounds; zero means 2 s .. 60 s. RateLimitWait is the floor after a 429,
	// because ct-go's GET path does not expose Retry-After; zero means 30 s.
	BackoffBase, BackoffMax, RateLimitWait time.Duration
}

// RFC6962 tails an RFC 6962 log. Only the STH signature is verified: no inclusion or
// consistency proofs (documented limitation).
type RFC6962 struct {
	cfg     RFC6962Config
	lc      *client.LogClient
	st      *stats
	issuers map[[32]byte][32]byte // sha256(issuer DER) -> sha256(issuer SPKI); one goroutine
}

func NewRFC6962(cfg RFC6962Config) (*RFC6962, error) {
	if cfg.PollInterval <= 0 {
		cfg.PollInterval = 2 * time.Second
	}
	if cfg.BatchSize <= 0 {
		cfg.BatchSize = 256
	}
	if cfg.BackoffBase <= 0 {
		cfg.BackoffBase, cfg.BackoffMax = 2*time.Second, 60*time.Second
	}
	if cfg.RateLimitWait <= 0 {
		cfg.RateLimitWait = 30 * time.Second
	}
	st := newStats(cfg.Name)
	lc, err := client.New(cfg.URL, newHTTPClient(st.bytesIn, 30*time.Second),
		jsonclient.Options{UserAgent: cfg.UserAgent, PublicKeyDER: cfg.PublicKeyDER})
	if err != nil {
		return nil, fmt.Errorf("%s: %w", cfg.Name, err)
	}
	if lc.Verifier == nil {
		return nil, fmt.Errorf("%s: no public key: STH signatures would not be verified", cfg.Name)
	}
	return &RFC6962{cfg: cfg, lc: lc, st: st, issuers: map[[32]byte][32]byte{}}, nil
}

func (r *RFC6962) Name() string   { return r.cfg.Name }
func (r *RFC6962) Health() Health { return r.st.health() }

func (r *RFC6962) Run(ctx context.Context, out chan<- Cert) error {
	bo := backoff{base: r.cfg.BackoffBase, max: r.cfg.BackoffMax}
	var size int64
	haveSize := false
	next := int64(-1)

	wait := func(err error) bool {
		r.st.fail(err)
		d := bo.next()
		var re client.RspError
		if errors.As(err, &re) && re.StatusCode == http.StatusTooManyRequests {
			d = max(d, r.cfg.RateLimitWait)
		}
		return sleep(ctx, d)
	}

	for ctx.Err() == nil {
		sth, err := r.lc.GetSTH(ctx)
		switch {
		case err != nil:
			if ctx.Err() != nil || !wait(err) {
				return ctx.Err()
			}
			continue
		case haveSize && int64(sth.TreeSize) < size:
			r.st.regression() // keep the old size and the cursor
		default:
			size, haveSize = int64(sth.TreeSize), true
		}
		r.st.treeSize.Store(size)
		if next < 0 {
			next = size
		}
		var skipped int64
		next, skipped = catchUp(next, size, r.cfg.MaxLag, 1)
		r.st.skippedCatchup.Add(skipped)

		failed := false
		for next < size && ctx.Err() == nil {
			end := min(next+r.cfg.BatchSize-1, size-1)
			resp, err := r.lc.GetRawEntries(ctx, next, end)
			if err == nil && len(resp.Entries) == 0 {
				err = errors.New("get-entries returned no entries")
			}
			if err != nil {
				if ctx.Err() != nil || !wait(err) {
					return ctx.Err()
				}
				failed = true
				break
			}
			// A short response is normal: take what came back and ask again from there.
			for _, le := range resp.Entries[:min(int64(len(resp.Entries)), end-next+1)] {
				c, ok := r.adapt(le)
				if ok {
					c.Index = next
					if !send(ctx, out, c) {
						return ctx.Err()
					}
				}
				next++
				r.st.next.Store(next)
			}
		}
		if failed {
			continue
		}
		r.st.next.Store(next)
		r.st.ok()
		bo.reset()
		if !sleep(ctx, r.cfg.PollInterval) {
			return ctx.Err()
		}
	}
	return ctx.Err()
}

// adapt decodes one get-entries leaf. Undecodable leaves and unparseable certificates are
// counted and skipped (the cursor still advances: RFC 6962 entries are not authenticated here).
func (r *RFC6962) adapt(le ct.LeafEntry) (Cert, bool) {
	var leaf ct.MerkleTreeLeaf
	if rest, err := cttls.Unmarshal(le.LeafInput, &leaf); err != nil || len(rest) > 0 || leaf.TimestampedEntry == nil {
		r.st.entriesRead.Add(1)
		r.st.decodeFail.Add(1)
		return Cert{}, false
	}
	te := leaf.TimestampedEntry
	ts := time.UnixMilli(int64(te.Timestamp))
	switch te.EntryType {
	case ct.PrecertLogEntryType:
		r.st.entry(true)
		var pce ct.PrecertChainEntry
		if rest, err := cttls.Unmarshal(le.ExtraData, &pce); err != nil || len(rest) > 0 || te.PrecertEntry == nil {
			r.st.decodeFail.Add(1)
			return Cert{}, false
		}
		key := te.PrecertEntry.IssuerKeyHash // names the final issuer, even with a precert signing cert
		c, err := buildCert(pce.PreCertificate.Data, true, &key, ts, r.cfg.CAs)
		if err != nil {
			r.st.parseFail(true)
			return Cert{}, false
		}
		c.Source = r.cfg.Name
		return c, true
	case ct.X509LogEntryType:
		r.st.entry(false)
		if te.X509Entry == nil {
			r.st.decodeFail.Add(1)
			return Cert{}, false
		}
		var key *[32]byte
		var chain ct.CertificateChain
		if rest, err := cttls.Unmarshal(le.ExtraData, &chain); err == nil && len(rest) == 0 && len(chain.Entries) > 0 {
			key = r.issuerKey(chain.Entries[0].Data)
		}
		c, err := buildCert(te.X509Entry.Data, false, key, ts, r.cfg.CAs)
		if err != nil {
			r.st.parseFail(false)
			return Cert{}, false
		}
		c.Source = r.cfg.Name
		return c, true
	default:
		r.st.entriesRead.Add(1)
		r.st.decodeFail.Add(1)
		return Cert{}, false
	}
}

func (r *RFC6962) issuerKey(der []byte) *[32]byte {
	h := sha256.Sum256(der)
	if k, ok := r.issuers[h]; ok {
		return &k
	}
	cert, err := x509.ParseCertificate(der)
	if err != nil {
		r.st.issuerFetchFail.Add(1)
		return nil
	}
	if len(r.issuers) >= issuerCacheSize {
		clear(r.issuers) // shortcut: wholesale reset, as in the static source
	}
	k := sha256.Sum256(cert.RawSubjectPublicKeyInfo)
	r.issuers[h] = k
	return &k
}
