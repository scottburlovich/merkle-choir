# Scoring

merkle-choir gives each certificate name a small score. If the score reaches the threshold, the name **looks suspicious**: it plays a sour sound and glows red.

This is a heuristic on the name alone. It reads only the DNS name. It does not look up the domain, fetch a page, check who owns it or use any reputation list. A high score means the name looks like a lookalike of a known brand. It does not mean the site is harmful, and a low score does not mean it is safe. No accuracy or detection rate is claimed.

The code is in `internal/score`. Every weight, list and the threshold lives in the `scoring` section of `config.yaml`.

## What is scored

- **The names.** Each DNS name in the certificate's Subject Alternative Names. If a certificate has no DNS names, its subject Common Name is used instead. IP addresses and other name types are not scored.
- **De-duplication.** Names are normalised first, then de-duplicated within the certificate. `*.a.example` and `a.example` count as one name, and the wildcard is remembered.
- **The cap.** Only the first 100 distinct valid names are examined, in certificate order. Any more are counted as truncated and never scored. A name that looks suspicious past the cap goes unseen. The wildcard and sensitive checks also see only those 100 names.
- **The certificate's score.** Each examined name is scored on its own. The certificate takes the highest score.
- **The representative name.** This is the name that is shown and played. It is the highest-scoring name. On a tie, the earlier name wins. If no name scores, it is the first valid name.
- **Flagged count.** The certificate looks suspicious if any examined name reaches the threshold. The count of flagged names is kept as well.

## Normalisation

Each raw name goes through `Normalize` before scoring. A name that fails any step is rejected. Rejected names are counted, but never scored or shown.

1. Trim spaces, lowercase, and drop one trailing dot.
2. Strip a leading `*.` and mark the name as a wildcard. A `*` anywhere else rejects the name.
3. Reject an empty name or one longer than 253 characters.
4. Convert to the ASCII form (A-labels, `xn--…` punycode) with the IDNA lookup rules in `golang.org/x/net/idna`. Any IDNA error rejects the name.
5. Check each label is letters, digits and hyphens only, 1 to 63 characters, and does not start or end with a hyphen. Underscores are rejected.
6. Convert back to the Unicode form (U-labels). This is what the brand and script rules read.
7. Find the public suffix and the registrable domain (the suffix plus one label) from the Public Suffix List. A name that is itself a public suffix is rejected. Unknown TLDs follow the list's default rule and are scored normally.
8. Split the Unicode labels to the left of the suffix on `.` and `-` into **tokens**. The ASCII form is not split, because `xn--` would break apart.

**Depth** is the number of labels to the left of the registrable domain. For `a.b.shop.example`, the registrable domain is `shop.example` and the depth is 2.

When a name has a Unicode form, the tooltip shows it. Invisible format characters, such as zero-width joiners, are shown as visible `\u{XXXX}` escapes.

## Rules and weights

These are the shipped values in `config.yaml`.

| Rule | Weight | Counted |
|---|---|---|
| Brand lookalike | 4 | once per name, best brand only |
| Homograph (confusable characters) | 5 | shares the brand slot above |
| Mixed scripts | 2 | once per name |
| Keyword | 1 | once per distinct keyword, at most 2 |
| Risky TLD | 1 | once per name |
| Structure | 1 | once per name |

**Threshold: 5.** A name with a score of 5 or more looks suspicious. A threshold of 0 turns flagging off.

So a brand lookalike alone (4) is not enough. It needs one more signal, such as a keyword. A homograph alone (5) is enough.

Each rule adds a short reason, such as `brand paypal (edit 1)` or `keyword login`. The reasons are shown with the name.

### Brand lookalike and homograph

`config.yaml` lists brands. Each brand has a name and the registrable domains it owns.

Every token is compared with every brand. Only the single strongest match counts, for one brand. A name that mentions three brands still gets one brand signal, never a sum. For that brand, a homograph match (5) beats a lookalike match (4).

A token is a **lookalike** when one of these holds:

- It equals the brand name.
- The brand is 5 or more characters, and the token is within a small edit distance. Brands of 5 to 8 characters allow 1 edit. Brands of 9 or more allow 2. Brands of 4 characters or fewer need an exact match.
- The brand is 6 or more characters, and the token contains it. For example, `paypalsecure` contains `paypal`.

Edit distance counts bytes, not characters. A swapped non-ASCII letter therefore counts as more than one edit. The homograph rule covers those cases.

A token is a **homograph** when it differs from the brand name but has the same skeleton. The skeleton follows Unicode UTS #39: decompose the text (NFD), replace each character using the confusables table, then decompose again. The table is `internal/score/confusables.txt`, Unicode version 16.0.0, embedded in the binary (see `NOTICE`). For example, `rn` and `m` share a skeleton, as do the digit `1` and the letter `l`, and Cyrillic `а` and Latin `a`.

The skeleton is case-sensitive, and names are lowercase. The table maps the digit `0` to a capital `O`, so `0` does not match a lowercase `o`. A swap of `0` for `o` is caught by edit distance instead, as a lookalike.

The brand signal **never** applies when:

- the registrable domain is one of that brand's own domains (it can still match a different brand);
- the registrable domain is on the global `allowlist` (no brand at all);
- the token is in `ignoreTokens`. This list holds common words one edit from a brand, such as `apply`, `stream` and `team`;
- the token equals the brand name **and** the registrable domain's own label is the brand name. `www.paypal.example` gets no brand signal. Such a name is most likely the brand's own country domain or a defensive registration. This rule is not in the brand's domain list, and it has a cost (see the limitations).

The allowlist and brand domains only remove the brand signal. Keywords, mixed scripts, TLD and structure still apply.

### Mixed scripts

A label scores if its letters come from more than one script. Each Unicode label is checked, including the suffix. Digits, hyphens and marks are ignored.

The check knows 15 scripts: Latin, Cyrillic, Greek, Armenian, Georgian, Cherokee, Han, Hiragana, Katakana, Hangul, Bopomofo, Arabic, Hebrew, Thai and Devanagari. Letters from other scripts are not counted.

Three mixes are allowed, as in the UTS #39 "highly restrictive" level: Latin with Han and Japanese kana, Latin with Han and Bopomofo, and Latin with Han and Hangul. So `東京tokyo.example` does not score, but `pаypal.example` with a Cyrillic `а` does.

### Keywords

A token scores if it exactly equals a word in `keywords`, such as `login`, `verify`, `account`, `billing` or `wallet`. Each distinct keyword scores once. At most 2 keywords count per name. Tokens come from every label left of the suffix, so subdomains count too. A keyword inside a longer token does not count: `paypalsecure` does not match `secure`.

### Risky TLD

The name scores if the last label of its public suffix is in `riskyTLDs`, such as `top`, `xyz` or `click`. These are TLDs where cheap registrations are common. The list is a judgement, not a measurement.

### Structure

The name scores once if either holds:

- the depth is 4 or more (`a.b.c.d.shop.example`), or
- the leftmost ASCII label is 20 or more characters long and its Shannon entropy is above 3.5 bits per character, so it looks random.

## Wildcards and sensitive names ("accents")

An **accent** is not a judgement. It marks a certificate that is notable but does not look suspicious.

- **Wildcard:** at least one examined name started with `*.`. The `*.` is stripped before scoring, so a wildcard does not change the score.
- **Sensitive:** at least one examined name sits under a sensitive suffix. The last label is in `sensitiveTLDs` (`gov`, `mil`, `bank`, `insurance`), or any label of the public suffix is in `sensitiveLabels` (`gov`, `govt`, `gouv`, `gob`, `gv`, `mil`). So a name under `gov.uk` is sensitive. `gov.example` is not, because `gov` there is not part of the suffix.

Each certificate goes to one place, in this order:

1. If it looks suspicious, it plays a sour sound and glows red. If it is also a wildcard, "wildcard certificate" is added to its reasons.
2. Otherwise, if it is a wildcard or sensitive, it plays as an accent.
3. Otherwise it plays as an ordinary note.

The accent shows the representative name. That may not be the name that made the certificate a wildcard or sensitive.

## Calibration

The rules are calibrated only against hand-written fixtures. There is no live labelling. The tests load the real `config.yaml`, so they check what ships. `config.demo.yaml` uses made-up brands and is not calibrated.

| File | Contents | Test expects |
|---|---|---|
| `testdata/score/positive.txt` | constructed lookalikes on `.example` and `.test` names | each looks suspicious, with the listed reasons |
| `testdata/score/negative.txt` | brand-owned domains, ordinary words close to a brand, real-world IDNs, deep cloud hostnames | none looks suspicious |
| `testdata/score/limitations.txt` | cases the heuristic gets wrong | the documented (wrong) outcome |

When the positive and negative cases overlap, a rule or list is adjusted first. If the overlap is built into the heuristic, the case moves to `limitations.txt`. The threshold is not bent to hide it.

If a code or config change alters a limitation's outcome, the test fails and asks for this page to be updated.

## Known limitations

These come from `testdata/score/limitations.txt`. Each is tested, so the outcome below is what the shipped config does.

| Name | Outcome | Why |
|---|---|---|
| `appleid-verify.example` | not flagged | `appleid` is 2 edits from `apple`. Brands under 6 letters are not substring-matched, so only the keyword scores. |
| a deep name on a risky TLD with two keywords and no brand, such as four nested labels above `wallet-update` on `.top` | not flagged | Without a brand, 2 keywords + risky TLD + structure total 4, below the threshold of 5. |
| `login.paypal.example` | not flagged | A registrable domain named exactly after a brand is treated as the brand's own, so this squat gets no brand signal. |
| `paypalsecure-login.example` | flagged | It flags, but not for the obvious reason. `paypalsecure` contains the brand, and keywords need an exact token. So the brand plus `login` flags it, not `secure`. |
| `chase-steam.example` | not flagged | Two brands score once (the strongest). With no other signal the total stays at 4. |
| `аррӏе.test` (all Cyrillic) | not flagged | Unicode 16 maps Cyrillic palochka (U+04CF) to `i`, so the skeleton is `appie`, not `apple`. |

Other limits that follow from the design:

- **Names past the cap.** Only the first 100 distinct names of a certificate are examined.
- **Brands not on the list.** A lookalike of a brand missing from `config.yaml` gets no brand signal.
- **Short brands.** Brands of 4 letters or fewer need an exact token, so typos of them are missed.
- **Byte-based edit distance.** A non-ASCII swap is not a lookalike by edit distance. It is caught only if the homograph rule matches.
- **Unlisted scripts.** The mixed-script rule sees only the 15 scripts above.
- **Name only.** Legitimate names can look suspicious, and harmful sites can have ordinary names.

## Out of scope

- **Whole-script confusables.** UTS #39 lists sets of letters in one script that can spell a word in another. These are not used. Only the confusables table is, which is why the all-Cyrillic case above is missed.
- **Restriction levels.** The UTS #39 restriction levels are not implemented as such. The mixed-script rule only borrows the three "highly restrictive" script combinations.
- **Anything beyond the name.** No DNS, WHOIS, page content, issuer reputation or certificate history.
