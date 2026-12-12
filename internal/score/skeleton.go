package score

import (
	_ "embed"
	"slices"
	"strconv"
	"strings"
	"sync"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

// confusables.txt is Unicode UTS #39 security data, version 16.0.0 (see NOTICE).
//
//go:embed confusables.txt
var confusablesTxt string

var (
	confusablesOnce sync.Once
	confusables     map[rune]string
)

func loadConfusables() {
	confusables = make(map[rune]string, 7000)
	for line := range strings.Lines(confusablesTxt) {
		line, _, _ = strings.Cut(line, "#")
		fields := strings.Split(line, ";")
		if len(fields) < 3 {
			continue
		}
		src := strings.Fields(fields[0])
		if len(src) != 1 {
			continue
		}
		from, err := strconv.ParseUint(src[0], 16, 32)
		if err != nil {
			continue
		}
		var to strings.Builder
		for _, cp := range strings.Fields(fields[1]) {
			v, err := strconv.ParseUint(cp, 16, 32)
			if err != nil {
				to.Reset()
				break
			}
			to.WriteRune(rune(v))
		}
		if to.Len() > 0 {
			confusables[rune(from)] = to.String()
		}
	}
}

// Skeleton implements the UTS #39 skeleton: NFD, map each code point through the
// confusables table, NFD again. Two strings are confusable when their skeletons match.
func Skeleton(s string) string {
	confusablesOnce.Do(loadConfusables)
	var b strings.Builder
	for _, r := range norm.NFD.String(s) {
		if m, ok := confusables[r]; ok {
			b.WriteString(m)
		} else {
			b.WriteRune(r)
		}
	}
	return norm.NFD.String(b.String())
}

// checkedScripts are the scripts scriptsOf can tell apart (Common/Inherited are ignored).
var checkedScripts = []struct {
	name string
	t    *unicode.RangeTable
}{
	{"Latin", unicode.Latin}, {"Cyrillic", unicode.Cyrillic}, {"Greek", unicode.Greek},
	{"Armenian", unicode.Armenian}, {"Georgian", unicode.Georgian}, {"Cherokee", unicode.Cherokee},
	{"Han", unicode.Han}, {"Hiragana", unicode.Hiragana}, {"Katakana", unicode.Katakana},
	{"Hangul", unicode.Hangul}, {"Bopomofo", unicode.Bopomofo}, {"Arabic", unicode.Arabic},
	{"Hebrew", unicode.Hebrew}, {"Thai", unicode.Thai}, {"Devanagari", unicode.Devanagari},
}

func scriptsOf(s string) map[string]bool {
	out := map[string]bool{}
	for _, r := range s {
		if !unicode.IsLetter(r) {
			continue
		}
		for _, sc := range checkedScripts {
			if unicode.Is(sc.t, r) {
				out[sc.name] = true
				break
			}
		}
	}
	return out
}

// mixedScript reports whether a label mixes scripts beyond the UTS #39
// "highly restrictive" combinations (Latin with Han+Kana, Han+Bopomofo, or Han+Hangul).
func mixedScript(label string) bool {
	sc := scriptsOf(label)
	if len(sc) <= 1 {
		return false
	}
	allowed := [][]string{
		{"Latin", "Han", "Hiragana", "Katakana"},
		{"Latin", "Han", "Bopomofo"},
		{"Latin", "Han", "Hangul"},
	}
	for _, set := range allowed {
		ok := true
		for s := range sc {
			ok = ok && slices.Contains(set, s)
		}
		if ok {
			return false
		}
	}
	return true
}
