import io

p = 'docs/TOOLS-LEDGER.md'
s = io.open(p, encoding='utf-8').read()
lines = s.split('\n')

FIXED = ("**FIXED 2026-12-09 — a structural match guard, not a lookahead regex.** `SinkRule` gains an optional "
"`matchGuard` (`spec-types.ts`) that receives the character window around a sighting — the matched text, the text "
"AT the match end, and the text before it — and returns whether it really is the dangerous operation. `matchSymbol` "
"consults it before building a sink match (`matcher.ts`), and a guard that THROWS keeps the sighting, so a broken "
"guard can never drop a lead. `bash.sink.command_substitution` now declares `matchGuard: ({ atEnd }) => "
"!atEnd.startsWith('(')`: `$(` is command substitution, `$((` is arithmetic expansion and nothing inside it can "
"execute. The alternative was `\\$\\((?!\\()` — a negative lookahead, i.e. a new pattern, which this lane is forbidden "
"to add and which would have been a new false-positive source")

VERIFIED = ("**VERIFIED — RED before, GREEN after, and the census moves.** Probe `work/probe-sec007.ts` **4/4 exit 0**: "
"two positives must yield no lead (`sleep $((attempt * 2))` and `attempt=$((attempt + 1))` with a real source in the "
"symbol) and **two controls MUST still lead** (an unquoted `x=$(cat $1)` substitution, and `out=$(curl -s http://…)`). "
"**Shown RED on the pre-fix code:** removing the guard fails exactly `arithmetic-sleep` with `got=lead(2)` "
"(the two `$((` sightings) → **exit 1, 3/4**. "
"**End-to-end census on the real fixture: 26 → 22 leads**, and the `database/run_money_verification.sh` arithmetic "
"leads are gone (that file now contributes 0 leads). "
"**Two corrections this probe forced on itself, both recorded because they are the lesson:** (1) its first negative "
"controls used `\"$(cat …)\"`, which the bash masker blanks BY DESIGN, so those substitutions were never detectable and "
"the control could not fail; (2) its first arithmetic case had NO SOURCE in the symbol, so it passed for that reason "
"and stayed green even with the guard removed — a vacuous green caught by planting the mutant, not by reading the "
"output. Both are why the mutant is planted before the row is closed")

updated = 0
for i, l in enumerate(lines):
    if l.startswith('| SEC-007 |'):
        cols = l.split(' | ')
        cols[4] = FIXED
        cols[5] = VERIFIED
        lines[i] = ' | '.join(cols)
        updated += 1
        break

io.open(p, 'w', encoding='utf-8').write('\n'.join(lines))
print("SEC-007 updated:", updated)
