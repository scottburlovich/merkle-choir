// Package score normalises certificate DNS names and scores them with an explainable,
// config-driven heuristic. A flag means "looks suspicious", never "is phishing".
package score

import (
	"errors"
	"fmt"
	"strings"
	"unicode"

	"golang.org/x/net/idna"
	"golang.org/x/net/publicsuffix"
)

// Domain is a validated, normalised DNS name. It is the only input the scorer accepts.
type Domain struct {
	ASCII       string   // A-label form, lowercase, no wildcard, no trailing dot
	Unicode     string   // U-label form (equals ASCII when there are no IDN labels)
	Wildcard    bool     // the SAN started with "*."
	Suffix      string   // public suffix, e.g. "co.uk"
	ICANN       bool     // suffix is an ICANN (not private) suffix
	Registrable string   // eTLD+1, A-label form
	Depth       int      // labels left of the registrable domain
	Tokens      []string // U-label labels left of the suffix, split on '-' (A-labels would split "xn--")
	Leftmost    string   // leftmost A-label
}

var (
	ErrInvalid      = errors.New("invalid DNS name")
	ErrPublicSuffix = errors.New("name is a public suffix")
)

// Normalize validates a raw SAN and returns its normalised form.
// Rejected names (ErrInvalid, ErrPublicSuffix) are never scored or shown.
func Normalize(raw string) (Domain, error) {
	var d Domain
	s := strings.TrimSuffix(strings.ToLower(strings.TrimSpace(raw)), ".")
	if rest, ok := strings.CutPrefix(s, "*."); ok {
		d.Wildcard, s = true, rest
	}
	if s == "" || strings.Contains(s, "*") || len(s) > 253 {
		return d, ErrInvalid
	}
	ascii, err := idna.Lookup.ToASCII(s)
	if err != nil {
		return d, fmt.Errorf("%w: %v", ErrInvalid, err)
	}
	if !isLDH(ascii) {
		return d, ErrInvalid
	}
	uni, err := idna.Lookup.ToUnicode(ascii)
	if err != nil {
		return d, fmt.Errorf("%w: %v", ErrInvalid, err)
	}
	d.ASCII, d.Unicode = ascii, uni

	d.Suffix, d.ICANN = publicsuffix.PublicSuffix(ascii)
	reg, err := publicsuffix.EffectiveTLDPlusOne(ascii)
	if err != nil {
		return d, ErrPublicSuffix
	}
	d.Registrable = reg

	labels := strings.Split(ascii, ".")
	ulabels := strings.Split(uni, ".")
	if len(ulabels) != len(labels) {
		return d, ErrInvalid
	}
	n := len(labels) - (strings.Count(d.Suffix, ".") + 1) // labels left of the suffix (>= 1)
	d.Depth = n - 1
	d.Leftmost = labels[0]
	for i := range n {
		d.Tokens = append(d.Tokens, strings.Split(ulabels[i], "-")...)
	}
	return d, nil
}

func isLDH(s string) bool {
	for _, label := range strings.Split(s, ".") {
		if len(label) == 0 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for i := 0; i < len(label); i++ {
			c := label[i]
			if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-') {
				return false
			}
		}
	}
	return true
}

// DisplayUnicode returns the U-label form for a tooltip, or "" when it adds nothing.
// Format characters (category Cf, e.g. ZWJ/ZWNJ) are made visible as \u{XXXX}.
func (d Domain) DisplayUnicode() string {
	if d.Unicode == d.ASCII {
		return ""
	}
	var b strings.Builder
	for _, r := range d.Unicode {
		if unicode.Is(unicode.Cf, r) || unicode.IsControl(r) {
			fmt.Fprintf(&b, `\u{%04X}`, r)
			continue
		}
		b.WriteRune(r)
	}
	return b.String()
}

// Display is the shown name, with the wildcard restored.
func (d Domain) Display() string {
	if d.Wildcard {
		return "*." + d.ASCII
	}
	return d.ASCII
}
