import io

p = 'docs/TOOLS-LEDGER.md'
lines = io.open(p, encoding='utf-8').read().split('\n')

ROW = (
    "| SEC-011 | **high** | **`open_redirect` — a rule family the descriptor has ALWAYS advertised — was unreachable "
    "in the corpus's dominant language, and its selector was wrong even where it existed.** Two defects in one family. "
    "(1) The `javascript` spec had NO redirect sink at all, so `res.redirect(req.query.next)` yields nothing under "
    "`javascript` while the identical source under `typescript` yields `open_redirect` — measured, same string, two "
    "languages. JavaScript is 940 of the corpus's files against TypeScript's 305, so the family was invisible exactly "
    "where it matters. (2) `argument:\"first\"` was the wrong selector for a redirect: Express's `res.redirect` takes an "
    "OPTIONAL status code first, so `res.redirect(302, url)` puts the URL in argument 1 and `res.redirect(url)` puts it "
    "in argument 0 — `first` therefore inspected the STATUS CODE `302` and missed every production redirect that carries "
    "a status. SampleApp has three real redirect sites and all three pass a status (`ad_serving_routes.js:521,550,567`) | "
    "`grep -n redirect src/intelligence/security/rebuild/specs/javascript.ts` → **no match** (before); "
    "`work/probe-zero-families.ts` → `DEAD open_redirect` before, `FIRES` after; reproduction of the selector defect: "
    "`analyzeSymbol({language:\"javascript\", source:\"…res.redirect(302, req.query.next)…\"})` → **NONE**, while "
    "`res.redirect(next)` → `open_redirect: \"n\"` — the argument text in the evidence is the literal `302` | "
    "**FIXED 2026-12-09.** (1) `javascript.sink.open-redirect` added, matching the TypeScript spec's shape "
    "(`res|response . redirect(` and `res|response . location =`). (2) `SinkRule.argument` gains **`last`** = the final "
    "argument expression, implemented in `selectSinkArguments`; a redirect's TARGET is always last, whatever the arity. "
    "Retargeted `javascript.sink.open-redirect` and `typescript.redirect.response` to it. This is a selector, not a new "
    "pattern, so it adds no false-positive surface | "
    "**VERIFIED — the family fires in every language that declares it, and the selector fix is proved on the shape that "
    "was broken.** `work/probe-zero-families.ts` **exit 0, `0 of 4 declared family(ies) cannot fire`** (was 1 of 4 dead: "
    "`open_redirect`). `work/dbg-redirect2.ts` isolates the selector: `res.redirect(302, req.query.next)` → "
    "`open_redirect` (was NONE), `res.redirect(302, u)` through a local → `open_redirect`, and the documented "
    "no-interprocedural-flow limit is demonstrated honestly beside it — `res.redirect(302, r.toString())` where "
    "`r = new URL(t)` still yields NOTHING, because the value passes through a CALL and the engine has no interprocedural "
    "flow (the spec's own declared limit, not a regression from this fix). "
    "**Census unchanged at 26 and that is the correct result, not a null result:** all three real SampleApp redirect "
    "sites take their URL from the database (`ad.link_url` from `adService.getAdById`), so there is no intra-symbol "
    "source→sink flow to report. The fix converts a SILENT miss into a PROVEN-CORRECT absence — before it, the tool "
    "could not have told a reader which of those two things it was. All five SEC probes green; `npx tsc --noEmit` exit 0 |"
)

n = len(lines)
for i, l in enumerate(lines):
    if l.startswith('| SEC-010 |'):
        n = i + 1
lines.insert(n, ROW)
io.open(p, 'w', encoding='utf-8').write('\n'.join(lines))
print("SEC-011 inserted after SEC-010")
