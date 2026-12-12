package score

// MaxNames is how many distinct names per certificate are examined; the rest are
// counted in Truncated and never scored, so a suspicious name past the cap goes unseen.
const MaxNames = 100

// Issuance summarises every SAN of one certificate.
type Issuance struct {
	Rep       Domain // highest-scoring name, or the first valid name if none scores
	RepResult Result
	Names     int // distinct valid names, including truncated ones
	Flagged   int // distinct flagged names
	Truncated int // distinct names beyond MaxNames, not examined
	Rejected  int // names that failed normalisation or are public suffixes
	Wildcard  bool
	Sensitive bool
}

// Valid reports whether the certificate had at least one usable name.
func (is Issuance) Valid() bool { return is.Names > 0 }

// ScoreIssuance normalises, de-duplicates and scores a certificate's names.
// "*.a.example" and "a.example" are one name; the wildcard flag is kept.
func (s *Scorer) ScoreIssuance(raw []string) Issuance {
	var is Issuance
	seen := make(map[string]int, len(raw)) // ASCII -> index in doms
	var doms []Domain
	for _, r := range raw {
		d, err := Normalize(r)
		if err != nil {
			is.Rejected++
			continue
		}
		if i, ok := seen[d.ASCII]; ok {
			doms[i].Wildcard = doms[i].Wildcard || d.Wildcard
			continue
		}
		seen[d.ASCII] = len(doms)
		doms = append(doms, d)
	}
	is.Names = len(doms)
	if len(doms) > MaxNames {
		is.Truncated = len(doms) - MaxNames
		doms = doms[:MaxNames]
	}
	for i, d := range doms {
		res := s.Score(d)
		if res.Flagged {
			is.Flagged++
		}
		if i == 0 || res.Score > is.RepResult.Score {
			is.Rep, is.RepResult = d, res
		}
		is.Wildcard = is.Wildcard || d.Wildcard
		is.Sensitive = is.Sensitive || s.Sensitive(d)
	}
	return is
}
