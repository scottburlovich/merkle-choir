package score

import (
	"fmt"
	"math"
	"slices"
	"strings"
)

// Config is the tunable scoring configuration (config.yaml "scoring").
type Config struct {
	Threshold int     `yaml:"threshold"`
	Weights   Weights `yaml:"weights"`
	Brands    []Brand `yaml:"brands"`
	// Allowlist holds registrable domains that never receive a brand signal.
	Allowlist    []string `yaml:"allowlist"`
	IgnoreTokens []string `yaml:"ignoreTokens"`
	Keywords     []string `yaml:"keywords"`
	RiskyTLDs    []string `yaml:"riskyTLDs"`
	// SensitiveTLDs match the last label (".gov", ".bank"); SensitiveLabels match any
	// label of the public suffix ("gov" in "gov.uk", "gouv" in "gouv.fr").
	SensitiveTLDs   []string `yaml:"sensitiveTLDs"`
	SensitiveLabels []string `yaml:"sensitiveLabels"`
}

type Weights struct {
	Brand       int `yaml:"brand"`
	Homograph   int `yaml:"homograph"`
	MixedScript int `yaml:"mixedScript"`
	Keyword     int `yaml:"keyword"`
	TLD         int `yaml:"tld"`
	Structure   int `yaml:"structure"`
}

type Brand struct {
	Name    string   `yaml:"name"`
	Domains []string `yaml:"domains"` // registrable domains the brand owns
}

// Result explains one domain's score.
type Result struct {
	Score   int
	Reasons []string
	Flagged bool
}

// Scorer is immutable after New and safe for concurrent use.
type Scorer struct {
	cfg       Config
	skeletons map[string]string // brand name -> skeleton
	ignore    map[string]bool
	keywords  map[string]bool
	risky     map[string]bool
	sensTLD   map[string]bool
	sensLabel map[string]bool
	allow     map[string]bool
	owned     map[string]map[string]bool // brand -> registrable domains
}

const maxKeywords = 2

func set(xs []string) map[string]bool {
	m := make(map[string]bool, len(xs))
	for _, x := range xs {
		m[strings.ToLower(strings.TrimPrefix(x, "."))] = true
	}
	return m
}

func New(cfg Config) *Scorer {
	s := &Scorer{
		cfg: cfg, skeletons: map[string]string{}, owned: map[string]map[string]bool{},
		ignore: set(cfg.IgnoreTokens), keywords: set(cfg.Keywords), risky: set(cfg.RiskyTLDs),
		sensTLD: set(cfg.SensitiveTLDs), sensLabel: set(cfg.SensitiveLabels), allow: set(cfg.Allowlist),
	}
	for _, b := range cfg.Brands {
		s.skeletons[b.Name] = Skeleton(b.Name)
		s.owned[b.Name] = set(b.Domains)
	}
	return s
}

// Sensitive reports whether the domain sits under a sensitive suffix (.gov, .bank, gov.uk...).
func (s *Scorer) Sensitive(d Domain) bool {
	labels := strings.Split(d.Suffix, ".")
	if s.sensTLD[labels[len(labels)-1]] {
		return true
	}
	return slices.ContainsFunc(labels, func(l string) bool { return s.sensLabel[l] })
}

// Score applies every signal to one normalised domain. Each signal contributes at most
// once per domain, except keywords (once per distinct keyword, at most maxKeywords).
func (s *Scorer) Score(d Domain) Result {
	var r Result
	add := func(w int, reason string) {
		r.Score += w
		r.Reasons = append(r.Reasons, reason)
	}

	if w, reason := s.brandSignal(d); w > 0 {
		add(w, reason)
	}
	for _, label := range strings.Split(d.Unicode, ".") {
		if mixedScript(label) {
			add(s.cfg.Weights.MixedScript, "mixed scripts")
			break
		}
	}
	seen := map[string]bool{}
	for _, t := range d.Tokens {
		if s.keywords[t] && !seen[t] && len(seen) < maxKeywords {
			seen[t] = true
			add(s.cfg.Weights.Keyword, "keyword "+t)
		}
	}
	labels := strings.Split(d.Suffix, ".")
	if tld := labels[len(labels)-1]; s.risky[tld] {
		add(s.cfg.Weights.TLD, "risky TLD ."+tld)
	}
	switch {
	case d.Depth >= 4:
		add(s.cfg.Weights.Structure, fmt.Sprintf("deep nesting (%d)", d.Depth))
	case len(d.Leftmost) >= 20 && entropy(d.Leftmost) > 3.5:
		add(s.cfg.Weights.Structure, "random-looking label")
	}
	r.Flagged = s.cfg.Threshold > 0 && r.Score >= s.cfg.Threshold
	return r
}

// brandSignal returns the single strongest brand match: max(lookalike, homograph) for
// the best brand, never a sum, and never when the domain is owned or allowlisted.
func (s *Scorer) brandSignal(d Domain) (int, string) {
	if s.allow[d.Registrable] {
		return 0, ""
	}
	// The label of the registrable domain, e.g. "paypal" in "paypal.de".
	regLabel, _, _ := strings.Cut(d.Registrable, ".")
	best, reason := 0, ""
	consider := func(w int, why string) {
		if w > best {
			best, reason = w, why
		}
	}
	for _, b := range s.cfg.Brands {
		if s.owned[b.Name][d.Registrable] {
			continue
		}
		for _, t := range d.Tokens {
			if s.ignore[t] {
				continue
			}
			// A registrable domain named exactly after the brand (paypal.de, www.paypal.de) is
			// most likely the brand's own ccTLD or a defensive registration. Known limitation:
			// a squat such as login.paypal.example therefore gets no brand signal.
			if t == b.Name && regLabel == b.Name {
				continue
			}
			switch {
			case t == b.Name:
				consider(s.cfg.Weights.Brand, "brand "+b.Name)
			case len(b.Name) >= 5 && abs(len(t)-len(b.Name)) <= maxEdits(b.Name) && levenshtein(t, b.Name) <= maxEdits(b.Name):
				consider(s.cfg.Weights.Brand, fmt.Sprintf("brand %s (edit %d)", b.Name, levenshtein(t, b.Name)))
			case len(b.Name) >= 6 && strings.Contains(t, b.Name):
				consider(s.cfg.Weights.Brand, "contains brand "+b.Name)
			}
			if t != b.Name && Skeleton(t) == s.skeletons[b.Name] {
				consider(s.cfg.Weights.Homograph, "looks like "+b.Name+" (confusable characters)")
			}
		}
	}
	return best, reason
}

func maxEdits(brand string) int {
	switch n := len(brand); {
	case n <= 4:
		return 0
	case n <= 8:
		return 1
	default:
		return 2
	}
}

func abs(x int) int { return max(x, -x) }

func levenshtein(a, b string) int {
	prev := make([]int, len(b)+1)
	cur := make([]int, len(b)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(a); i++ {
		cur[0] = i
		for j := 1; j <= len(b); j++ {
			cost := 1
			if a[i-1] == b[j-1] {
				cost = 0
			}
			cur[j] = min(prev[j]+1, cur[j-1]+1, prev[j-1]+cost)
		}
		prev, cur = cur, prev
	}
	return prev[len(b)]
}

func entropy(s string) float64 {
	counts := map[rune]float64{}
	for _, r := range s {
		counts[r]++
	}
	var h float64
	n := float64(len([]rune(s)))
	for _, c := range counts {
		p := c / n
		h -= p * math.Log2(p)
	}
	return h
}
