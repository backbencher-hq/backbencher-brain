import io

p = 'docs/TOOLS-LEDGER.md'
lines = io.open(p, encoding='utf-8').read().split('\n')

ROW = (
    "| SEC-012 | **medium** | **The Phase-0 contract gate has been RED on a correct registry since before this lane opened, "
    "because it asserts a WIRE FORMAT the registry no longer prints.** `verify-security-phase0.ts:106` builds "
    "`^tiers: ${scan} scan / ${leads} leads / ${unsupported} unsupported (of ${total} analyzers)` and requires it to "
    "match `formatSecurityTierDeclaration()`. The registry prints `tiers (analyzer registry census, project-independent): "
    "0 scan / 39 lead-tier analyzers / 14 unsupported (of 53 analyzer specs) — …`, so the assertion can never match: it "
    "expects a bare `tiers:` prefix rather than the registry's parenthetical, and the word `leads` rather than "
    "`lead-tier analyzers`. **Two of the gate's own comments show the drift was known:** the `registry.tier-sum` block "
    "says tier counts are registry-derived *\"not typed here\"* and names `36/17` as a value that \"failed on every "
    "intentional coverage change\" — yet the assertion directly above it still reconstructs the line by hand. Same "
    "§0.8b class as SEC-010: the gate keeps a second copy of a fact the registry owns. The second failure in the same "
    "run, `website.no-scanner-claim`, is a DIFFERENT and unrelated pre-existing defect in generated website data and is "
    "left to whoever owns `docs/data/public-tools.json` | "
    "**MEASURED, and proved not-mine:** `npx tsx script/m72/verify-security-phase0.ts` → `M72 PHASE-0 SECURITY CONTRACT: "
    "FAIL — 37 checks, 35 passed, 2 failed` with `FAIL: registry.declaration`. **The gate and the registry are both "
    "untouched by this lane:** `git show 4fed8d11c^:src/intelligence/security/rebuild/registry.ts | grep -c "
    "'lead-tier analyzers'` → **1**, i.e. the registry printed that wording BEFORE this lane's first commit, and "
    "`git show --stat` over all six SEC commits shows `verify-security-phase0.ts` in **none** of them. The gate's last "
    "change is the release commit `44fd487f2` | "
    "**RECORDED, NOT FIXED — and deliberately so.** Repairing it is a one-line change to the assertion, but it is a "
    "gate in a different milestone's suite (`m72`) whose failure is not caused by any SEC row, and quietly editing "
    "another milestone's gate so my lane reads green is exactly the self-certification §0.3 forbids. Filed so the "
    "failure is owned and visible instead of being mistaken for a regression from SEC-004..SEC-011. **The evidence that "
    "it is not a regression:** all six SEC gates in this lane's own suites are green (`verify-security-contract` 28/28, "
    "`verify-security-handler` 68/68, `verify-security-adversarial` 69/69, `verify-security-docs` 25/25, "
    "`verify-security-engine` exit 0, `verify-security-matrix` exit 0, `verify-security-flow-boundary` exit 0) |"
)

n = len(lines)
for i, l in enumerate(lines):
    if l.startswith('| SEC-011 |'):
        n = i + 1
lines.insert(n, ROW)
io.open(p, 'w', encoding='utf-8').write('\n'.join(lines))
print("SEC-012 inserted")
