import io

p = 'docs/TOOLS-LEDGER.md'
lines = io.open(p, encoding='utf-8').read().split('\n')

for i, l in enumerate(lines):
    if l.startswith('| SEC-012 |'):
        cols = l.split(' | ')
        cols[2] = (
            "**Two gates in the `m72` security suite are RED for reasons that predate this lane, and one of them has "
            "been red on a CORRECT registry.** "
            "(a) `verify-security-phase0.ts:106` asserts a WIRE FORMAT the registry no longer prints: it builds "
            "`^tiers: ${scan} scan / ${leads} leads / ${unsupported} unsupported (of ${total} analyzers)` against "
            "`formatSecurityTierDeclaration()`, which actually prints `tiers (analyzer registry census, "
            "project-independent): 0 scan / 39 lead-tier analyzers / 14 unsupported (of 53 analyzer specs) — …`. The "
            "assertion can never match: wrong prefix, and `leads` where the registry says `lead-tier analyzers`. Two of "
            "the gate's OWN comments show the drift was known — `registry.tier-sum` says tier counts are registry-derived "
            "*\"not typed here\"* and names `36/17` as a value that \"failed on every intentional coverage change\" — yet "
            "the assertion directly above still reconstructs the line by hand. Same §0.8b class as SEC-010. "
            "(b) `verify-security-fixtures.ts` needs `validation/m72/fixtures/<language>/` for 39 languages; that tree is "
            "**not in git** (`git ls-files validation/m72/fixtures` → 0) and not on disk, so `dirs=0 expected=39`, "
            "`fixtures.reconcile` lists all 39 as missing, and `negative.mutated-rule` fails for want of a python fixture. "
            "That is an ABSENT INPUT, not a code defect. "
            "(c) The `website.no-scanner-claim` failure in the same run is a third, unrelated defect in generated website "
            "data (`docs/data/public-tools.json`), owned by whoever generates it"
        )
        cols[4] = (
            "**RECORDED, NOT FIXED — deliberately, and this is the §0.3 line.** Each is a one-line repair, and each "
            "belongs to another milestone's suite. Quietly editing another gate so my lane reads green is exactly the "
            "self-certification §0.3 forbids, so they are filed to be OWNED rather than mistaken for regressions from "
            "SEC-004..SEC-011. "
            "(a) would be fixed by comparing the declaration to itself instead of to a literal — the SEC-010 repair. "
            "(b) needs the fixture tree committed or the check made to skip-declare when the input is absent; either is "
            "an m72 decision. "
            "(c) needs the website data regenerated, which is a different lane's artifact"
        )
        cols[5] = (
            "**MEASURED, and proved not-mine.** "
            "`npx tsx script/m72/verify-security-phase0.ts` → `M72 PHASE-0 SECURITY CONTRACT: FAIL — 37 checks, 35 "
            "passed, 2 failed, 0 KNOWN-GAP`, `FAIL: registry.declaration`. "
            "`npx tsx script/m72/verify-security-fixtures.ts` → `M72 SECURITY FIXTURES: FAIL — 0 languages, 4 checks, "
            "1 passed, 3 failed`, `fixtures.derive FAIL — dirs=0 expected=39`. "
            "**Not-mine, three ways:** `git show 4fed8d11c^:src/intelligence/security/rebuild/registry.ts | grep -c "
            "'lead-tier analyzers'` → **1**, i.e. the registry printed that wording BEFORE this lane's first commit; "
            "`git ls-files validation/m72/fixtures | wc -l` → **0**, so the fixture input was never committed at all; and "
            "`git show --stat` over all seven SEC commits shows `verify-security-phase0.ts` and "
            "`verify-security-fixtures.ts` in **none** of them (last touched by the release commit `44fd487f2`). "
            "**The lane's own seven security gates are all green** — `verify-security-contract` 28/28, "
            "`verify-security-handler` 68/68, `verify-security-adversarial` 69/69, `verify-security-docs` 25/25, "
            "`verify-security-engine` exit 0, `verify-security-matrix` exit 0, `verify-security-flow-boundary` exit 0 — "
            "so the two red `m72` gates are not hiding a SEC regression"
        )
        lines[i] = ' | '.join(cols)
        break

io.open(p, 'w', encoding='utf-8').write('\n'.join(lines))
print("SEC-012 widened to both gates")
