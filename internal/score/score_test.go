package score

import (
	"bufio"
	"errors"
	"os"
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"
)

// shippedScorer loads the scoring section of the real config.yaml, so the fixtures
// calibrate what actually ships.
func shippedScorer(t *testing.T) *Scorer {
	t.Helper()
	b, err := os.ReadFile("../../config.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var cfg struct {
		Scoring Config `yaml:"scoring"`
	}
	if err := yaml.Unmarshal(b, &cfg); err != nil {
		t.Fatal(err)
	}
	return New(cfg.Scoring)
}

func fixture(t *testing.T, name string) [][]string {
	t.Helper()
	f, err := os.Open("../../testdata/score/" + name)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var rows [][]string
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := sc.Text()
		if strings.TrimSpace(line) == "" || strings.HasPrefix(line, "#") {
			continue
		}
		rows = append(rows, strings.Split(line, "\t"))
	}
	return rows
}

func mustScore(t *testing.T, s *Scorer, name string) Result {
	t.Helper()
	d, err := Normalize(name)
	if err != nil {
		t.Fatalf("%s: normalize: %v", name, err)
	}
	return s.Score(d)
}

func TestPositiveFixtures(t *testing.T) {
	s := shippedScorer(t)
	for _, row := range fixture(t, "positive.txt") {
		res := mustScore(t, s, row[0])
		if !res.Flagged {
			t.Errorf("%s: not flagged (score %d, %v)", row[0], res.Score, res.Reasons)
			continue
		}
		all := strings.Join(res.Reasons, "; ")
		for _, want := range strings.Split(row[1], " | ") {
			if !strings.Contains(all, want) {
				t.Errorf("%s: reasons %q lack %q", row[0], all, want)
			}
		}
	}
}

func TestNegativeFixtures(t *testing.T) {
	s := shippedScorer(t)
	for _, row := range fixture(t, "negative.txt") {
		if res := mustScore(t, s, row[0]); res.Flagged {
			t.Errorf("%s: flagged (score %d, %v)", row[0], res.Score, res.Reasons)
		}
	}
}

func TestLimitationFixtures(t *testing.T) {
	s := shippedScorer(t)
	for _, row := range fixture(t, "limitations.txt") {
		if len(row) != 3 || row[2] == "" {
			t.Fatalf("limitation %q needs an outcome and an explanation", row[0])
		}
		res := mustScore(t, s, row[0])
		if want := row[1] == "flag"; res.Flagged != want {
			t.Errorf("%s: documented as %s but got flagged=%v (%v); update docs/scoring.md", row[0], row[1], res.Flagged, res.Reasons)
		}
	}
}

func TestBrandSignalOncePerDomain(t *testing.T) {
	res := mustScore(t, shippedScorer(t), "paypal-apple-coinbase.example")
	n := 0
	for _, r := range res.Reasons {
		if strings.Contains(r, "brand") || strings.Contains(r, "looks like") {
			n++
		}
	}
	if n != 1 || res.Score != 4 {
		t.Fatalf("want exactly one brand signal worth 4, got %d signals, score %d: %v", n, res.Score, res.Reasons)
	}
}

func TestKeywordCap(t *testing.T) {
	res := mustScore(t, shippedScorer(t), "login-verify.secure-account.example")
	if res.Score != maxKeywords || len(res.Reasons) != maxKeywords {
		t.Fatalf("keywords not capped at %d: %v", maxKeywords, res.Reasons)
	}
}

func TestNormalizeRejects(t *testing.T) {
	for _, tc := range []struct {
		in   string
		want error
	}{
		{"foo_bar.example", ErrInvalid},
		{"*.*.example", ErrInvalid},
		{"a.*.example", ErrInvalid},
		{"-bad.example", ErrInvalid},
		{"", ErrInvalid},
		{strings.Repeat("a", 64) + ".example", ErrInvalid},
		{"com", ErrPublicSuffix},
		{"github.io", ErrPublicSuffix},
	} {
		if _, err := Normalize(tc.in); !errors.Is(err, tc.want) {
			t.Errorf("Normalize(%q) = %v, want %v", tc.in, err, tc.want)
		}
	}
}

func TestNormalizeForms(t *testing.T) {
	d, err := Normalize("*.WWW.München.DE.")
	if err != nil {
		t.Fatal(err)
	}
	if !d.Wildcard || d.ASCII != "www.xn--mnchen-3ya.de" || d.Registrable != "xn--mnchen-3ya.de" ||
		d.Suffix != "de" || d.Depth != 1 || d.Display() != "*.www.xn--mnchen-3ya.de" {
		t.Fatalf("unexpected normalisation: %+v", d)
	}
	if d.DisplayUnicode() != "www.münchen.de" {
		t.Fatalf("DisplayUnicode = %q", d.DisplayUnicode())
	}
	if plain, _ := Normalize("bakery.example"); plain.DisplayUnicode() != "" {
		t.Fatal("ASCII name should have no separate Unicode display")
	}
}

func TestDisplayUnicodeEscapesFormatCharacters(t *testing.T) {
	// Persian "mi-khaham" with a ZWNJ in a valid joining context (IDNA CONTEXTJ).
	d, err := Normalize("می‌خواهم.example")
	if err != nil {
		t.Fatalf("valid ZWNJ label rejected: %v", err)
	}
	if got := d.DisplayUnicode(); !strings.Contains(got, `\u{200C}`) || strings.ContainsRune(got, '‌') {
		t.Fatalf("ZWNJ not made visible: %q", got)
	}
}

func TestSkeleton(t *testing.T) {
	for _, pair := range [][2]string{{"paypa1", "paypal"}, {"rnicrosoft", "microsoft"}, {"сһаѕе", "chase"}} {
		if Skeleton(pair[0]) != Skeleton(pair[1]) {
			t.Errorf("skeleton(%q) != skeleton(%q)", pair[0], pair[1])
		}
	}
	if Skeleton("bakery") == Skeleton("paypal") {
		t.Fatal("unrelated strings share a skeleton")
	}
}

func TestScoreIssuance(t *testing.T) {
	s := shippedScorer(t)
	names := []string{"*.shop.example", "shop.example", "paypal-login.example", "bad_name.example", "com"}
	for i := range MaxNames + 5 {
		names = append(names, "h"+strings.Repeat("x", i%7)+string(rune('a'+i%26))+".example")
	}
	is := s.ScoreIssuance(names)
	if is.Rep.ASCII != "paypal-login.example" || !is.RepResult.Flagged {
		t.Fatalf("representative should be the flagged name, got %s %+v", is.Rep.ASCII, is.RepResult)
	}
	if !is.Wildcard || is.Rejected != 2 || is.Flagged != 1 {
		t.Fatalf("wildcard=%v rejected=%d flagged=%d", is.Wildcard, is.Rejected, is.Flagged)
	}
	if is.Truncated != is.Names-MaxNames || is.Truncated <= 0 {
		t.Fatalf("names=%d truncated=%d", is.Names, is.Truncated)
	}
	if !s.ScoreIssuance([]string{"portal.gov.uk"}).Sensitive || s.ScoreIssuance([]string{"gov.example"}).Sensitive {
		t.Fatal("sensitive suffix detection wrong")
	}
}
