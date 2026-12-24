# Cross-language route resolver — controller ∘ action composition (xl-routes lane)

Status: IN PROGRESS (incremental append). Do not read as final until the END marker.

## 1. Defect (given, not re-litigated)
## 2. Code read: normalizeRoutePath / deriveHttpContract
## 3. AspNetCore fixture: absolute vs composed census
## 4. Implementation: composition algorithm
## 5. Measurement A — unit-level before/after (script/xl/measure-route-composition.ts)
## 6. Measurement B — fixture edge proof
## 7. Regression: python/js/java/dart arms
## 8. What remains unfixed / spec completeness of [controller] and [action]
## 9. Reproduce — exact commands

### 2.1 State found on entry
`src/ast/cross-language-bridges.ts` is MODIFIED vs HEAD (`git diff --stat` = 597 insertions, 26 deletions)
and already carries an ASP.NET composition arm: `parseAttributeRouteFacts`, `substituteRouteTokens`,
`composeRoutePair`, `composeAttributeRoute`, `controllerTokenName`, `routePatternMatches`, plus a
`ROUTE_PARAM_FAMILIES` gate and `normalizeRoutePath` parameter collapse. `script/xl/` exists but holds only
two scratch probes (`_probe.ts`, `_t.mjs`) — NO measurement script. No C# composed fixture. No report.
So this lane's job is: VERIFY the arm, MEASURE it against the real store, PROVE it with a fixture,
and declare what it does not cover.

Census on the aspnetcore store (`c5afae0c…`), command in §9:
- csharp symbols whose source_text carries a route attribute token: 990 (the 772 given is the
  narrower "carries a route ATTRIBUTE at the top of the declaration" count — measured below).
### 2.2 DEFECT FOUND IN THE LANE'S OWN ARM (not the given defect)
The candidate query selects symbols by `source_text LIKE '%[HttpGet%'` etc. with NO `symbol_type`
filter, so a CLASS carrying `[Route("...")]` enters the action arm and is composed AS AN ACTION.
Measured (`GROUP BY symbol_type`, command §9):
  method 647, class 300, struct 1  — the class rows are not actions.
A class is the OWNER whose template composes with its methods; composing it as an action invents
routes like `/AntiforgeryMiddlewareTest/TestController` (visible in the sample output of the first
measurement run). Fix: restrict the action arm to action-like symbol types. Owner lookup is unaffected
(`ownerOf` fetches by id, no type filter).
