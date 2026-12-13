// Package ingest tails CT logs (Static CT and RFC 6962) and the synthetic fixture,
// turning entries into Certs on a bounded channel.
package ingest

import (
	"context"
	"crypto/sha256"
	"crypto/x509"
	"errors"
	"net"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Cert is one parsed log entry. The adapter derives the issuance identity and CA key,
// so issuer details never travel further down the pipeline.
type Cert struct {
	Source    string
	Index     int64
	Precert   bool
	Timestamp time.Time // CT entry timestamp (SCT time)
	ID        [16]byte  // issuance identity, see issuanceID
	IDExact   bool      // false: issuer key unknown, DN fallback used
	CA        string
	DNSNames  []string
	// For the page's hover card: the issuer's name, validity, and SHA-256 of the logged DER (for a
	// precert, of the precert, which differs from the final certificate's).
	Issuer    string
	NotBefore time.Time
	NotAfter  time.Time
	SHA256    [32]byte
}

// Source produces Certs until ctx is cancelled. Every send must be cancellation-aware.
type Source interface {
	Name() string
	Run(ctx context.Context, out chan<- Cert) error
	Health() Health
}

// Source states, from the source's own point of view.
const (
	StateStarting = "starting"
	StateLive     = "live"
	StateLagging  = "lagging"
	StateDegraded = "degraded"
	StateDown     = "down"
)

// Health is a point-in-time snapshot of a source's counters.
type Health struct {
	Name             string           `json:"name"`
	State            string           `json:"state"`
	EntriesRead      int64            `json:"entriesRead"` // every entry, including parse failures
	EntriesX509      int64            `json:"entriesX509"`
	EntriesPrecert   int64            `json:"entriesPrecert"`
	ParseFailX509    int64            `json:"parseFailX509"`
	ParseFailPrecert int64            `json:"parseFailPrecert"`
	DecodeFail       int64            `json:"decodeFail"` // leaf structure undecodable (RFC 6962 only)
	SkippedCatchup   int64            `json:"skippedCatchup"`
	IssuerFetchFail  int64            `json:"issuerFetchFail"`
	Regressions      int64            `json:"regressions"`
	Retries          int64            `json:"retries"`
	BytesIn          int64            `json:"bytesIn"` // wire bytes, TLS included
	ErrorsByClass    map[string]int64 `json:"errorsByClass,omitempty"`
	LastError        string           `json:"lastError,omitempty"`
	LastSuccess      time.Time        `json:"lastSuccess"`
	TreeSize         int64            `json:"treeSize"`
	Next             int64            `json:"next"`
}

// stats holds a source's counters; safe for concurrent Health() reads.
type stats struct {
	name                                           string
	started                                        time.Time
	entriesRead, entriesX509, entriesPrecert       atomic.Int64
	parseFailX509, parseFailPrecert, decodeFail    atomic.Int64
	skippedCatchup, issuerFetchFail, regressions   atomic.Int64
	retries, treeSize, next, lastOK, lastRegressNs atomic.Int64
	bytesIn                                        *atomic.Int64

	mu        sync.Mutex
	byClass   map[string]int64
	lastError string
}

func newStats(name string) *stats {
	return &stats{name: name, started: time.Now(), bytesIn: new(atomic.Int64), byClass: map[string]int64{}}
}

func (s *stats) entry(precert bool) {
	s.entriesRead.Add(1)
	if precert {
		s.entriesPrecert.Add(1)
	} else {
		s.entriesX509.Add(1)
	}
}

func (s *stats) parseFail(precert bool) {
	if precert {
		s.parseFailPrecert.Add(1)
	} else {
		s.parseFailX509.Add(1)
	}
}

func (s *stats) ok() { s.lastOK.Store(time.Now().UnixNano()) }

func (s *stats) regression() {
	s.regressions.Add(1)
	s.lastRegressNs.Store(time.Now().UnixNano())
}

// fail records an error for diagnostics only; classification never moves a cursor.
func (s *stats) fail(err error) {
	s.retries.Add(1)
	s.mu.Lock()
	s.byClass[Classify(err)]++
	s.lastError = err.Error()
	s.mu.Unlock()
}

func (s *stats) health() Health {
	s.mu.Lock()
	byClass := make(map[string]int64, len(s.byClass))
	for k, v := range s.byClass {
		byClass[k] = v
	}
	lastErr := s.lastError
	s.mu.Unlock()
	h := Health{
		Name: s.name, EntriesRead: s.entriesRead.Load(), EntriesX509: s.entriesX509.Load(),
		EntriesPrecert: s.entriesPrecert.Load(), ParseFailX509: s.parseFailX509.Load(),
		ParseFailPrecert: s.parseFailPrecert.Load(), DecodeFail: s.decodeFail.Load(),
		SkippedCatchup: s.skippedCatchup.Load(), IssuerFetchFail: s.issuerFetchFail.Load(),
		Regressions: s.regressions.Load(), Retries: s.retries.Load(), BytesIn: s.bytesIn.Load(),
		ErrorsByClass: byClass, LastError: lastErr, TreeSize: s.treeSize.Load(), Next: s.next.Load(),
	}
	if ns := s.lastOK.Load(); ns > 0 {
		h.LastSuccess = time.Unix(0, ns)
	}
	h.State = state(time.Now(), s.started, h.LastSuccess, time.Unix(0, s.lastRegressNs.Load()))
	return h
}

// state: live = a successful pass within 30 s; lagging = within 2 min; down = otherwise
// (after a 2-minute start-up grace); degraded = live but a tree regression in the last 5 min.
func state(now, started, lastOK, lastRegress time.Time) string {
	switch {
	case lastOK.IsZero() && now.Sub(started) < 2*time.Minute:
		return StateStarting
	case lastOK.IsZero() || now.Sub(lastOK) > 2*time.Minute:
		return StateDown
	case now.Sub(lastOK) > 30*time.Second:
		return StateLagging
	case now.Sub(lastRegress) < 5*time.Minute:
		return StateDegraded
	default:
		return StateLive
	}
}

// Classify labels an error for /status and logs. The pinned libraries expose HTTP status
// and hash mismatches only as message text, so this is best-effort and never drives control flow.
func Classify(err error) string {
	if err == nil {
		return ""
	}
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return "timeout"
	}
	msg := err.Error()
	switch {
	case strings.Contains(msg, "status code 429"), strings.Contains(msg, `"429`):
		return "rate-limit"
	case strings.Contains(msg, "hash mismatch"), strings.Contains(msg, "does not match"),
		strings.Contains(msg, "failed to verify"), strings.Contains(msg, "signature"):
		return "integrity"
	case strings.Contains(msg, "status code"), strings.Contains(msg, "HTTP Status"), strings.Contains(msg, "HTTP status"):
		return "http"
	case strings.Contains(msg, "failed to cut entry"), strings.Contains(msg, "trailing data"):
		return "decode"
	}
	var ue *url.Error
	var ne net.Error
	if errors.As(err, &ue) || errors.As(err, &ne) {
		return "transport"
	}
	return "other"
}

// CAMapper maps an issuer Organization to a CA key by substring, first match wins.
type CAMapper []CARule

type CARule struct {
	Match string `yaml:"match"`
	Key   string `yaml:"key"`
}

func (m CAMapper) Key(orgs []string) string {
	for _, r := range m {
		for _, o := range orgs {
			if strings.Contains(o, r.Match) {
				return r.Key
			}
		}
	}
	return "other"
}

// buildCert parses a full certificate DER (never a bare TBS) and derives the issuance ID.
// issuerKey is SHA-256 of the issuer's SubjectPublicKeyInfo, or nil if unknown.
func buildCert(der []byte, precert bool, issuerKey *[32]byte, ts time.Time, cas CAMapper) (Cert, error) {
	c, err := x509.ParseCertificate(der)
	if err != nil {
		return Cert{}, err
	}
	out := Cert{Precert: precert, Timestamp: ts, CA: cas.Key(c.Issuer.Organization), DNSNames: c.DNSNames,
		Issuer: issuerName(c.Issuer.Organization, c.Issuer.CommonName), NotBefore: c.NotBefore, NotAfter: c.NotAfter, SHA256: sha256.Sum256(der)}
	if len(out.DNSNames) == 0 && c.Subject.CommonName != "" {
		out.DNSNames = []string{c.Subject.CommonName}
	}
	out.ID, out.IDExact = issuanceID(issuerKey, c.RawIssuer, c.SerialNumber.Bytes())
	return out, nil
}

// issuerName joins the issuing organisation and its intermediate's name: "Let's Encrypt R11".
func issuerName(orgs []string, cn string) string {
	org := ""
	if len(orgs) > 0 {
		org = orgs[0]
	}
	if org == "" || strings.Contains(cn, org) {
		return cn
	}
	return strings.TrimSpace(org + " " + cn)
}

// issuanceID is SHA-256(issuerKeyHash || serial)[:16]; a precert and its final certificate
// share it. Without the issuer key it falls back to the issuer DN, which never matches an
// exact ID (approximate: may double-count).
func issuanceID(issuerKey *[32]byte, rawIssuer, serial []byte) (id [16]byte, exact bool) {
	h := sha256.New()
	if issuerKey != nil {
		h.Write(issuerKey[:])
		exact = true
	} else {
		h.Write([]byte("dn"))
		h.Write(rawIssuer)
	}
	h.Write(serial)
	copy(id[:], h.Sum(nil))
	return id, exact
}

// catchUp bounds how far a source may lag: beyond maxLag it jumps forward, rounded up to
// the next tile boundary, never past the verified size.
func catchUp(next, size, maxLag, align int64) (newNext, skipped int64) {
	if maxLag <= 0 || size-next <= maxLag {
		return next, 0
	}
	target := size - maxLag
	if align > 1 {
		target = (target + align - 1) / align * align
	}
	target = min(target, size)
	if target <= next {
		return next, 0
	}
	return target, target - next
}

// send hands a Cert to the processor or gives up when ctx is cancelled.
func send(ctx context.Context, out chan<- Cert, c Cert) bool {
	select {
	case out <- c:
		return true
	case <-ctx.Done():
		return false
	}
}
