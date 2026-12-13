package stream

import (
	"testing"
	"time"

	"github.com/scottburlovich/merkle-choir/internal/ingest"
)

func TestInfoOf(t *testing.T) {
	if infoOf(ingest.Cert{Source: "fixture"}) != nil {
		t.Fatal("a cert without details sends no info block")
	}
	nb := time.Date(2026, 12, 12, 0, 0, 0, 0, time.UTC)
	c := ingest.Cert{Source: "argon", Precert: true, Issuer: "Let's Encrypt R11", NotBefore: nb, NotAfter: nb.Add(90 * 24 * time.Hour)}
	c.SHA256[0], c.SHA256[31] = 0xab, 0x01
	i := infoOf(c)
	if i.Issuer != "Let's Encrypt R11" || i.Log != "argon" || !i.Precert || i.NotBefore != nb.UnixMilli() || i.NotAfter != nb.Add(90*24*time.Hour).UnixMilli() {
		t.Fatalf("info = %+v", i)
	}
	if len(i.SHA256) != 64 || i.SHA256[:2] != "ab" || i.SHA256[62:] != "01" {
		t.Fatalf("fingerprint = %q", i.SHA256)
	}
}
