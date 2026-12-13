package ingest

import "testing"

func TestIssuerName(t *testing.T) {
	for _, c := range []struct {
		orgs []string
		cn   string
		want string
	}{
		{[]string{"Let's Encrypt"}, "R11", "Let's Encrypt R11"},
		{[]string{"Google Trust Services"}, "WR1", "Google Trust Services WR1"},
		{[]string{"DigiCert Inc"}, "DigiCert Inc TLS RSA SHA256 2020 CA1", "DigiCert Inc TLS RSA SHA256 2020 CA1"}, // org already in the name
		{nil, "Some CA", "Some CA"},
	} {
		if got := issuerName(c.orgs, c.cn); got != c.want {
			t.Errorf("issuerName(%q, %q) = %q, want %q", c.orgs, c.cn, got, c.want)
		}
	}
}
