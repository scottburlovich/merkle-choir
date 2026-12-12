package ingest

import "time"

// Dedupe remembers recent issuance IDs in two generations. A generation rotates every
// window, or early when it reaches maxPerGen, so memory stays bounded. It is approximate:
// a precert and final certificate further apart than one window are counted twice.
// Not safe for concurrent use; the processor goroutine owns it.
type Dedupe struct {
	cur, prev map[[16]byte]struct{}
	window    time.Duration
	maxPerGen int
	rotatedAt time.Time
	Rotations int
}

func NewDedupe(window time.Duration, maxPerGen int) *Dedupe {
	return &Dedupe{cur: map[[16]byte]struct{}{}, prev: map[[16]byte]struct{}{}, window: window, maxPerGen: maxPerGen}
}

// Seen records id and reports whether it was already present.
func (d *Dedupe) Seen(id [16]byte, now time.Time) bool {
	if d.rotatedAt.IsZero() {
		d.rotatedAt = now
	}
	if now.Sub(d.rotatedAt) >= d.window || len(d.cur) >= d.maxPerGen {
		d.prev, d.cur = d.cur, make(map[[16]byte]struct{}, len(d.cur))
		d.rotatedAt = now
		d.Rotations++
	}
	if _, ok := d.cur[id]; ok {
		return true
	}
	if _, ok := d.prev[id]; ok {
		d.cur[id] = struct{}{}
		return true
	}
	d.cur[id] = struct{}{}
	return false
}

// Len is the number of remembered IDs (at most 2 * maxPerGen).
func (d *Dedupe) Len() int { return len(d.cur) + len(d.prev) }
