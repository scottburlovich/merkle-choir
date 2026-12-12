package ingest

import (
	"context"
	"crypto"
	"crypto/sha256"
	"fmt"
	"sync"
	"time"

	"filippo.io/sunlight"
	"golang.org/x/mod/sumdb/tlog"
)

// StaticConfig configures a c2sp.org/static-ct-api log source.
type StaticConfig struct {
	Name             string
	MonitoringPrefix string
	PublicKey        crypto.PublicKey
	UserAgent        string
	MaxLag           int64
	PollInterval     time.Duration
	CAs              CAMapper
	// Timeout bounds how long Entries may take to yield one entry, Retry-After waits included.
	Timeout time.Duration
	// Backoff bounds; zero means 2 s .. 60 s.
	BackoffBase, BackoffMax time.Duration
}

// Static tails a tiled log. Recovery policy (docs/architecture.md):
//   - the only per-entry skip is a certificate that fails x509 parsing on an authenticated leaf;
//   - any iterator error (fetch, decode, hash mismatch, anything) leaves the cursor where it is
//     and retries with backoff and a fresh checkpoint;
//   - the bounded catch-up jump is the only way past a permanently bad tile.
type Static struct {
	cfg    StaticConfig
	client *sunlight.Client
	st     *stats

	mu      sync.Mutex
	issuers map[[32]byte]issuerResult // chain fingerprint -> issuer key hash
}

type issuerResult struct {
	key     [32]byte
	ok      bool
	expires time.Time
}

const issuerCacheSize = 1024

func NewStatic(cfg StaticConfig) (*Static, error) {
	if cfg.PollInterval <= 0 {
		cfg.PollInterval = 2 * time.Second
	}
	if cfg.Timeout <= 0 {
		cfg.Timeout = 30 * time.Second
	}
	if cfg.BackoffBase <= 0 {
		cfg.BackoffBase, cfg.BackoffMax = 2*time.Second, 60*time.Second
	}
	st := newStats(cfg.Name)
	client, err := sunlight.NewClient(&sunlight.ClientConfig{
		MonitoringPrefix: cfg.MonitoringPrefix,
		PublicKey:        cfg.PublicKey,
		HTTPClient:       newHTTPClient(st.bytesIn, 15*time.Second),
		UserAgent:        cfg.UserAgent,
		Timeout:          cfg.Timeout,
		ConcurrencyLimit: 4,
	})
	if err != nil {
		return nil, fmt.Errorf("%s: %w", cfg.Name, err)
	}
	return &Static{cfg: cfg, client: client, st: st, issuers: map[[32]byte]issuerResult{}}, nil
}

func (s *Static) Name() string   { return s.cfg.Name }
func (s *Static) Health() Health { return s.st.health() }

func (s *Static) Run(ctx context.Context, out chan<- Cert) error {
	bo := backoff{base: s.cfg.BackoffBase, max: s.cfg.BackoffMax}
	var tree tlog.Tree
	haveTree := false
	next := int64(-1)

	for ctx.Err() == nil {
		// Fresh verified checkpoint every pass; it is the only source of tree size.
		// sunlight's Timeout bounds Entries only; torchwood honours Retry-After without limit.
		cctx, cancel := context.WithTimeout(ctx, s.cfg.Timeout)
		cp, _, err := s.client.Checkpoint(cctx)
		cancel()
		switch {
		case err != nil:
			if ctx.Err() != nil {
				return ctx.Err()
			}
			s.st.fail(err)
			if !sleep(ctx, bo.next()) {
				return ctx.Err()
			}
			continue
		case haveTree && cp.N < tree.N:
			s.st.regression() // keep the old tree and the cursor
		default:
			tree, haveTree = cp.Tree, true
		}
		s.st.treeSize.Store(tree.N)
		if next < 0 {
			next = tree.N // tail from the head: no backfill
		}
		var skipped int64
		next, skipped = catchUp(next, tree.N, s.cfg.MaxLag, sunlight.TileWidth)
		s.st.skippedCatchup.Add(skipped)

		if next < tree.N {
			for i, e := range s.client.Entries(ctx, tree, next) {
				s.st.entry(e.IsPrecert)
				if c, err := s.adapt(ctx, e); err != nil {
					s.st.parseFail(e.IsPrecert) // authenticated leaf, bad certificate: the one per-entry skip
				} else {
					c.Index = i
					if !send(ctx, out, c) {
						return ctx.Err() // cursor stays at i: the entry was not handed off
					}
				}
				next = i + 1
				s.st.next.Store(next)
			}
			if err := s.client.Err(); err != nil {
				if ctx.Err() != nil {
					return ctx.Err()
				}
				s.st.fail(err) // cursor unchanged; retry with a fresh checkpoint
				if !sleep(ctx, bo.next()) {
					return ctx.Err()
				}
				continue
			}
		}
		s.st.next.Store(next)
		s.st.ok()
		bo.reset()
		if !sleep(ctx, s.cfg.PollInterval) {
			return ctx.Err()
		}
	}
	return ctx.Err()
}

func (s *Static) adapt(ctx context.Context, e *sunlight.LogEntry) (Cert, error) {
	ts := time.UnixMilli(e.Timestamp)
	if e.IsPrecert {
		// LogEntry.Certificate is only the TBS for precerts; PreCertificate is the full DER.
		key := e.IssuerKeyHash
		c, err := buildCert(e.PreCertificate, true, &key, ts, s.cfg.CAs)
		c.Source = s.cfg.Name
		return c, err
	}
	var key *[32]byte
	if len(e.ChainFingerprints) > 0 {
		key = s.issuerKey(ctx, e.ChainFingerprints[0])
	}
	c, err := buildCert(e.Certificate, false, key, ts, s.cfg.CAs)
	c.Source = s.cfg.Name
	return c, err
}

// issuerKey returns SHA-256 of the issuer's SPKI, cached (negative results for 5 minutes).
// A failed fetch means the DN fallback ID is used for that certificate.
func (s *Static) issuerKey(ctx context.Context, fp [32]byte) *[32]byte {
	s.mu.Lock()
	r, ok := s.issuers[fp]
	s.mu.Unlock()
	if ok && (r.ok || time.Now().Before(r.expires)) {
		if r.ok {
			return &r.key
		}
		return nil
	}
	fctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	cert, err := s.client.Issuer(fctx, fp)
	r = issuerResult{expires: time.Now().Add(5 * time.Minute)}
	if err != nil {
		s.st.issuerFetchFail.Add(1)
	} else {
		r.key, r.ok = sha256.Sum256(cert.RawSubjectPublicKeyInfo), true
	}
	s.mu.Lock()
	if len(s.issuers) >= issuerCacheSize {
		clear(s.issuers) // shortcut: wholesale reset; a few hundred live issuers fit easily
	}
	s.issuers[fp] = r
	s.mu.Unlock()
	if r.ok {
		return &r.key
	}
	return nil
}
