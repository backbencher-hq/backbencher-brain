import io

p = 'docs/TOOLS-LEDGER.md'
lines = io.open(p, encoding='utf-8').read().split('\n')

ROW = (
    "| SEC-010 | **medium** | **Two of this tool's own gates hardcoded the tier counts their own subject DERIVES, "
    "so both sat RED against a CORRECT doc and answer, as an unclearable KNOWN-GAP.** "
    "`verify-security-handler.ts:285` required `/0 scan \\/ 36 leads \\/ 17 unsupported/` and "
    "`verify-security-adversarial.ts:292,353,410` required the same literal, while "
    "`formatSecurityTierDeclaration()` publishes `0 scan / 39 lead-tier analyzers / 14 unsupported (of 53)`. "
    "Measured: the answer text quoted in the adversarial gate's OWN failure message is the correct 39/14 line — "
    "the gate went red while printing the evidence that it was wrong. This is the §0.8b two-derivations bug in a "
    "gate rather than an answer: the doc, the registry and the gate each kept a copy of one fact, and the copies "
    "drifted. It had been masked for some time because a `KNOWN-GAP` is not a failure, so nobody was told to look | "
    "`script/m13/verify-security-handler.ts:285` (before); `script/m13/verify-security-adversarial.ts:292,353,410` "
    "(before); reproduction: `npx tsx script/m13/verify-security-handler.ts` → "
    "`Sec2: KNOWN-GAP (67/68)` with `FAIL: honesty: docs/BB_SECURITY.md states the Phase-0 answer contract` while "
    "`grep -c '39 lead-tier analyzers' docs/BB_SECURITY.md` → **3** | "
    "**FIXED 2026-12-09** — the counts are no longer written down anywhere but the registry. The handler gate "
    "compares the doc against `formatSecurityTierDeclaration()`'s own line, so the doc and the assertion cannot "
    "disagree; the adversarial gate gained one `declaredTierLine()` predicate (a PREFIX match on the "
    "project-independent tier line) used by all three of its assertions, so the registry's counts are never "
    "restated. Neither fix widens the check: both still require the line to be present, and the prefix is the exact "
    "published one | "
    "**VERIFIED — both gates GREEN, and the fix proved able to fail on a mutant that changes the ANSWER, not the gate.** "
    "Before: handler `Sec2: KNOWN-GAP (67/68)`, adversarial `Sec3: KNOWN-GAP (64/69)`. "
    "After: **`Sec2: VERIFIED (68/68 passed, 13 negatives)` exit 0** and **`Sec3: VERIFIED (69/69 passed, 25 negatives)` exit 0**, "
    "`npx tsc --noEmit` exit 0. "
    "**RED, planted in the ANSWER** (suppressing `formatSecurityTierDeclaration()` from the handler): **5 checks fail**, "
    "including `CLI: the answer declares the tiers and the stored-lead census`, and the failure text names the expected "
    "registry line. **RED, planted in the DOC** (all 2 occurrences rewritten to the old literal): "
    "`FAIL: honesty: docs/BB_SECURITY.md states the Phase-0 answer contract` → `Sec2: KNOWN-GAP (67/68)`. "
    "**Two vacuous mutants are recorded because they are the lesson:** mutating the TIER COUNTS in the doc while "
    "leaving one correct copy behind stayed green (2 copies replaced of 3 needed), and making `declaredTierLine()` "
    "return true unconditionally stayed green too — proving the predicate is not the only thing that assertion "
    "requires. A gate mutant must be planted where the claim lives |"
)

n = len(lines)
for i, l in enumerate(lines):
    if l.startswith('| SEC-009 |'):
        n = i + 1
lines.insert(n, ROW)
io.open(p, 'w', encoding='utf-8').write('\n'.join(lines))
print("SEC-010 inserted at line", n + 1)
