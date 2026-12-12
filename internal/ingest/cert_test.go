package ingest

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"
)

func TestCatchUp(t *testing.T) {
	for _, tc := range []struct{ next, size, maxLag, align, want, skipped int64 }{
		{100, 200, 2048, 256, 100, 0},     // within lag
		{512, 3072, 2048, 256, 1024, 512}, // rounded up to a tile boundary
		{0, 2100, 2048, 256, 256, 256},    // never past the verified size
		{0, 2049, 2048, 256, 256, 256},    //
		{0, 2049, 2048, 4096, 2049, 2049}, // rounding clamps to size
		{10, 600, 100, 1, 500, 490},       // RFC 6962: no alignment
		{900, 950, 0, 256, 900, 0},        // disabled
	} {
		got, skipped := catchUp(tc.next, tc.size, tc.maxLag, tc.align)
		if got != tc.want || skipped != tc.skipped || got > tc.size {
			t.Errorf("catchUp(%d,%d,%d,%d) = %d,%d want %d,%d", tc.next, tc.size, tc.maxLag, tc.align, got, skipped, tc.want, tc.skipped)
		}
	}
}

func TestIssuanceIDFallbackNeverMatchesExact(t *testing.T) {
	key := [32]byte{1}
	a, exact := issuanceID(&key, []byte("issuer"), []byte{7})
	b, fallback := issuanceID(nil, []byte("issuer"), []byte{7})
	c, _ := issuanceID(&key, []byte("other DN"), []byte{7})
	if !exact || fallback || a == b || a != c {
		t.Fatal("exact IDs depend only on issuer key + serial; fallback IDs are distinct")
	}
}

func TestDedupeBounded(t *testing.T) {
	d := NewDedupe(time.Hour, 100)
	now := time.Now()
	id := func(i int) (x [16]byte) { copy(x[:], fmt.Sprint(i)); return }
	for i := range 1000 {
		if d.Seen(id(i), now) {
			t.Fatalf("%d seen twice", i)
		}
		if d.Len() > 200 {
			t.Fatalf("dedupe grew to %d, cap is 2*100", d.Len())
		}
	}
	if !d.Seen(id(999), now) {
		t.Fatal("recent ID forgotten")
	}
	if d.Seen(id(0), now) {
		t.Fatal("ID older than two generations should be forgotten")
	}
	d2 := NewDedupe(time.Minute, 1000)
	d2.Seen(id(1), now)
	d2.Seen(id(2), now)
	if !d2.Seen(id(1), now.Add(90*time.Second)) { // one rotation: still remembered (and refreshed)
		t.Fatal("previous generation forgotten too early")
	}
	d2.Seen(id(3), now.Add(4*time.Minute)) // second rotation
	if d2.Seen(id(2), now.Add(4*time.Minute)) {
		t.Fatal("an ID not seen for two windows should be forgotten")
	}
}

func TestClassify(t *testing.T) {
	for err, want := range map[error]string{
		context.DeadlineExceeded:                              "timeout",
		fmt.Errorf("tile/0/x001: unexpected status code 429"): "rate-limit",
		errors.New("hash mismatch for entry 5"):               "integrity",
		errors.New("tile: unexpected status code 404"):        "http",
		errors.New("failed to cut entry 3: short"):            "decode",
		errors.New("boom"):                                    "other",
	} {
		if got := Classify(err); got != want {
			t.Errorf("Classify(%v) = %s want %s", err, got, want)
		}
	}
}

func TestState(t *testing.T) {
	now := time.Now()
	start := now.Add(-time.Hour)
	never := time.Time{}
	for _, tc := range []struct {
		started, ok, regress time.Time
		want                 string
	}{
		{now, never, never, StateStarting},
		{start, never, never, StateDown},
		{start, now.Add(-5 * time.Second), never, StateLive},
		{start, now.Add(-time.Minute), never, StateLagging},
		{start, now.Add(-5 * time.Minute), never, StateDown},
		{start, now, now.Add(-time.Minute), StateDegraded},
	} {
		if got := state(now, tc.started, tc.ok, tc.regress); got != tc.want {
			t.Errorf("state = %s want %s", got, tc.want)
		}
	}
}
