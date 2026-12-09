import io

p = 'docs/TOOLS-LEDGER.md'
lines = io.open(p, encoding='utf-8').read().split('\n')

FIXED = ("**FIXED 2026-12-09 — containment, expressed as two predicates that each answer a question "
"`isSelfPair` does not.** `isSelfPair` asks whether the source token and the sink's CALLEE are the same token; it "
"cannot see a source nested inside the sink's ARGUMENT. `isSourceInsideSinkArgument` (exported from `flow.ts`) asks "
"that second question, and `evaluateSinkFlow` now filters on both. The rule is deliberately NOT \"inside means "
"false\": a sink whose argument is DATA (a query string, an HTML body, a file path) disqualifies a nested read, "
"because the read IS the operand — while a COMMAND SUBSTITUTION executes its body, so `o=$(cat $1)` must still lead. "
"Within a substitution the discriminator is whether the source is the COMMAND WORD producing the captured stdout "
"(`bash.source.http` = curl/wget: `H=$(curl … -w '%{http_code}')` captures a status code) or an ARGUMENT the command "
"consumes (`$1` that `cat` opens). Both arms are the measured shapes, not guesses").rstrip()

VERIFIED = ("**VERIFIED — RED before, GREEN after, and the census moves.** Probe `work/probe-sec008.ts` **4/4 exit 0**: "
"two positives must yield no lead (`H=$(curl … %{http_code})`, and `pool.query(fs.readFileSync('./m/01.sql'))` where "
"the read is the query argument) and **two controls MUST still lead** (`const sql = fs.readFileSync(req.query.f)` then "
"`pool.query(sql)` — a genuine assignment flow — and `o=$(cat $1)`). "
"**Shown RED on the pre-fix code:** removing the filter fails `bash: curl inside $()` → **exit 1, 3/4**. "
"**End-to-end census on the real fixture: 22 → 9 leads**, and every one of the 13 removals was hand-checked against "
"source (`work/raw/A-SEC007.txt` vs `A-SEC008-final.txt`): **11 are `pool.query(fs.readFileSync(<path>))`** — the read "
"is the statement being executed — and **2 are `curl` in command position** (`m17b_2897_proof.sh:65`, "
"`run_payment_e2e.sh:38`), which captures an HTTP status code into a variable that is echoed, never executed. "
"**The over-clearing trap this lane's model lane (bb_patterns, PATT-010/PATT-013) fell into twice is checked "
"explicitly:** the two SURVIVING SQL leads are the ones where the read is assigned first "
"(`const predicateSource = fs.readFileSync(…)` then `pool.query(predicateSource)`), which is a real flow and is KEPT. "
"**A false negative was introduced and caught mid-implementation:** the first draft of the predicate spared command "
"substitution wholesale and silently dropped `o=$(cat $1)`; the probe's control caught it before the row closed, and "
"that is why the predicate now distinguishes the command word from an argument. `npx tsc --noEmit` exit 0")

for i, l in enumerate(lines):
    if l.startswith('| SEC-008 |'):
        cols = l.split(' | ')
        cols[4] = FIXED
        cols[5] = VERIFIED
        lines[i] = ' | '.join(cols)
        print("cols:", len(cols))
        break

io.open(p, 'w', encoding='utf-8').write('\n'.join(lines))
