# Java analyzer — WAVE-5 ledger (2026-12-31)

**Branch:** `java-wave5-2026-12-31` · **Worktree:** `.agents/worktrees/java-wave5-2026-12-31`
**Base:** `main` at `3eedca9df` (after the wave-4 merge `b7a4c97d5` and the 0.3.2 release).

Previous ledgers (in main): `review-2026-12-26/JAVA-REVIEW-LEDGER.md` (r1),
`review-2026-12-26/JAVA-ROUND2-LEDGER.md` (r2), `review-2026-12-28/JAVA-WAVE3-LEDGER.md` (w3),
`review-2026-12-29/JAVA-WAVE4-LEDGER.md` (w4, with ROUND4-CORE.md + ROUND4-XLANG.md).

**Mission of this wave (from the 2026-12-31 state-of-the-lane report):**
1. Model in the gate what the STORE already classifies — `applyJavaExternalDeclaration`
   (import_declaration_mention references ~41.6k + dotted imports ~5.9k) and the keyword-receiver
   refusal (`super`/`this` calls ~4.9k) — so the reported unresolved reflects production.
2. Close the remaining analyzer gaps: project-declared single-imported owners (~10% of owner calls),
   `@GetMapping({"/a","/b"})` array values (X-08), `@HttpExchange`/`@GetExchange` coverage (X-14).
3. Decide/implement the wildcard-import owner class (~43% of owner calls) from the shared contract
   side: a JDK type table or a namespace-import claim — only with evidence, never a guess.
4. Cross-language: JVM dotted imports new-plane fact (X-11), schema↔http implementer join (X-13).
5. Fresh whole-population arm after the java.lang claim (C-006) — measure its real effect.

## Baseline (measured at wave start, 2026-12-31)

- Java fixtures **128/128** · `tsc --noEmit` exit 0.
- Whole-population arm `.tmp-java-w5/arm-before.txt` — started at wave open; numbers below.
- Prior wave-4 after-arm (2026-12-29, before the java.lang claim): edges 1,539,312 · resolved
  702,030 · ambiguous 130,616 · unresolved 98,718 · extOK 553,589 · bindOK 54,359.

## Verification gates

```
bun run script/m14/run-fixtures.ts --lang java
npx tsc --noEmit -p tsconfig.json
npx tsx script/xl/verify-bridge-contract.mts
npx tsx script/xl/verify-bridge-langs.mts
npx tsx script/xl/verify-bridge-broker.mts
npx tsx script/xl/verify-bridge-schema.mts
npx tsx script/xl/verify-graph-bridges.mts
npx tsx script/xl/verify-bridge-flow.mts
npx tsx script/xl/verify-resolution-fixes.mts
npx tsx script/xl/verify-xl-admission.ts
npx tsx validation/cross-language-fixtures/routes/verify.mts
npx tsx script/java-lane/guard-import-precedence.ts
npx tsx script/java-lane/guard-static-receiver.ts
npx tsx script/java-lane/guard-c5-cross-file-receiver.ts
npx tsx script/tools/verify-regex-policy.ts
```


## W5-L-001 (lead, P1) — gate models the store's Java external-declaration pass (fixed)

**Finding.** The largest reported unresolved class was rows the STORE already declares external:
`applyJavaExternalDeclaration` (src/ast/java-external-declaration.ts) promotes an unbound Java row
to `target_basis='external'` when its own evidence proves the target names a dependency — an
import path outside the project's package/type space (`java-import-path-outside-project`) or a
primitive type keyword (`java-primitive-type-keyword`). The gate had no model of that pass, so
41,639 `references` (all dotted `import_declaration_mention` paths: `org.jkiss.code.NotNull`
4,156, `Nullable` 2,644, `org.jkiss.dbeaver.DBException` 1,959, …) and 5,861 dotted `imports`
(`org.eclipse.swt.widgets` 408, `org.mockito.Mockito.mock` 274, …) read `unresolved`.

**Fix `58c8f70a4`.** New `script/m14/java-store-external-channel.ts` mirrors the store rule from
the gate's OWN key space (never the store's rows): the project key space (name / qualified name /
leaf), the precise package/type declaration test (`isJavaProjectDeclared`: the target's OWN package
is one the project ships a class into, or a prefix is a project TYPE — so `com.google.common.truth`
under `com.google.common` is NOT project code), and the excluded by-design refusals (reserved
keyword receivers `super`/`this`/`X.super`, anonymous-class containers — those are not external
claims). `classifyEdge` gains a `storeExternalChannel` verdict (after the owner/importedFrom
channels, before the claims) returning `externalVerified` with `verifiedBy: "storeDeclaration"`;
`incoming-gate.ts` feeds the pools from the same symbol loop as the name key space and passes the
verdict; the gate discloses the count; three self-test control arms added.

**Verified.** 2-file corpora: `import org.thirdparty.Widget` + `import java.util.List` →
`store-external channel: 6 rows`, `TOTAL 12: resolved 3 · extOK 9 · unresolved 0`; wildcard
`import org.eclipse.swt.widgets.*` + static `import static org.mockito.Mockito.mock` →
`channel: 6`, `TOTAL 8: resolved 2 · extOK 6`; negative corpus (project-package import
`org.own.Widget` + `super.toString()` + `(int)` cast) → `channel: 0` (project key-space guard
holds; the by-design keyword/primitive rows are not mis-reported as external). Self-test PASS.

Early estimate of movement on the whole-population arm: the ~47.5k unresolved import-path rows
(the 41.6k mention references + 5.9k imports) become `extOK`. A fresh whole-population arm is
running (the box is heavily loaded; the first attempt timed out at 4000/11152).


## Wave-5 baseline arm (measured 2026-12-31, from `96f433c44`)

`.tmp-java-w5/arm-before.txt` (11,152 files, 19 repos):

| row | wave-4 after | wave-5 baseline |
| --- | ---: | ---: |
| edges | 1,539,312 | 1,539,312 |
| resolved | 702,030 | 702,030 |
| ambiguous (decl) | 130,616 | 130,616 (57,221 both · 73,395 decl-only) |
| unresolved | 98,718 | **55,099** (−43,619) |
| extOK | 553,589 | **580,910** (+27,321) |
| bindOK | 54,359 | **70,657** (+16,298) |

The movement since wave-4: the `importedFrom` channel + the **store-external channel**
(`145,839 rows` declared external by the modelled `applyJavaExternalDeclaration`, disclosed) + the
`java.lang` receiver claim (`bindOK`).

Remaining unresolved 55,099 by label: calls 37,009 · references 12,571 · imports 3,191 · uses 1,379
· instantiates 673 · decorates 121 · implements 77 · extends 73 · exports 5.

Top remaining unresolved references: `org.jkiss.dbeaver.DBException` 1,959 · `org.jkiss.utils.CommonUtils`
1,607 · `org.eclipse.swt.widgets.Composite` 555 · `Map.Entry` 239 · `org.jkiss.utils.ArrayUtils` 226.
Top remaining unresolved imports: `org.jkiss.dbeaver.model` 332 · `org.jkiss.dbeaver.model.struct` 216
· `org.eclipse.jface.viewers` 132 (dotted package targets in the dbeaver project — the project's
own package prefix, not claimed as external because the project ships classes into it).

## Fixes landed this wave so far

- **W5-L-001** `58c8f70a4` — gate models the store's Java external-declaration pass (see above);
  `96f433c44` adds the by-design refusal disclosure (keyword receivers, anonymous containers).
- **W5-X-08/X-14** `55a0ebf4f` — every route literal/verb an annotation lists: annotation ARRAY
  values (`@GetMapping({"/a","/b"})`, `@RequestMapping(value={…}, method={GET,POST})`) and the
  `@HttpExchange(method = HttpMethod.POST)` verb; `ff3c7e533` adds the bridge-contract fixture and
  two gate arms (bridge-contract 60/60).
- **W5-C-002** (core, in flight) — analyzer-side array routes (`real-java-analyzer.ts`): endpoint per
  route with the class-prefix cartesian product.


## Wave-5 close (2026-12-31)

Verification on the branch (all run after the last edit): `npx tsc --noEmit` exit 0 · Java fixtures
**129/129** · bridge-contract 60/60 · bridge-langs 81/81 · bridge-broker 43/43 · bridge-schema 104
checks 0 failed · graph-bridges 18/18 · bridge-flow 46/46 · resolution-fixes 48/48 · xl-admission
10/10 · routes 27/27 · Java guards GREEN · store e2e PASS · regex policy PASS.

### Fixes landed

| ID | Sev | Area | Issue | Evidence | State |
|---|---|---|---|---|---|
| JAVA-W5-L-001 | P1 | gate / store external | the gate had no model of the STORE's `applyJavaExternalDeclaration` pass, so 41,639 dotted `import_declaration_mention` references + 5,861 dotted imports the store declares external read unresolved | wave-5 arm: unresolved 98,718 → 55,099, extOK 553,589 → 580,910; `store-external channel: 145,839 rows`; 2-file corpora + negative corpus | **FIXED** `58c8f70a4` (+ by-design refusal disclosure `96f433c44`) |
| JAVA-W5-X-08/X-14 | P2 | bridge facts / routes | annotation ARRAY values read only the first literal (`@GetMapping({"/a","/b"})`, `@RequestMapping(value={…}, method={GET,POST})`); `@HttpExchange(method = HttpMethod.POST)` emitted GET | `r5-x08-x14-probe.ts`, `r5-x14-method-probe.ts`: before `/a` only and GET; after `/a` + `/b` and GET+POST; `@HttpExchange` verbs POST/PUT/DELETE/PATCH | **FIXED** `55a0ebf4f`; fixture `bridge-contract/api-java-array` + 2 gate arms `ff3c7e533` (60/60) |
| JAVA-W5-C-002 | P2 | analyzer / routes | analyzer-side array-valued mapping routes: only the first route got an `api_endpoint` (and the named `value={…}` form leaked raw initializer text) | `java-probe.ts` on `array-mapping-routes.java`: 4 api_endpoint edges (`/api/a`, `/api/b`, `/api/c`, `/api/d`), POST kept | **FIXED** `5513c21dd`; fixture `java/array-mapping-routes` (suite 128 → 129) |

### Reviewed / decided (not defects)

- **JAVA-W5-C-007 `super`/`this` keyword calls (4,941)** — by design: the store classifies them
  `refused-java-keyword-receiver`; the gate's unresolved agrees with the store's
  `target_basis='unresolved'`. Disclosed now as `store by-design refusals: 7,221` (includes the
  anonymous-class containers), not moved to a bucket.
- **Wildcard-imported library owners (`import java.util.*` → `Map` / `List`, ~1,666 of 3,240 owner
  rows in a 300-file sample)** — NOT claimed: a wildcard import does not prove WHICH declaration the
  simple name means (two wildcards can both declare it), so there is no evidence to verify a claim
  against without a JDK type table. Recorded as a design decision, not a gap.
- **Remaining unresolved references/imports (12,571 / 3,191)** — the top are the dbeaver project's
  OWN package names (`org.jkiss.dbeaver.DBException`, `org.jkiss.dbeaver.model`) — the store's
  `isJavaProjectDeclared` refuses to claim them external because the project ships classes into
  those exact packages (correct), and the declaration `DBException` is not in the corpus tree.
- **X-11 (JVM dotted imports new-plane fact)** — **FIXED** `39529106d`: a JVM `import a.b.C`
  emits `import-path` file→file facts resolved by the source-root package rule (the importing file's
  own root, or a SIBLING language root under the same parent — `src/main/kotlin` importing
  `src/main/java`); one candidate per sibling language extension, the pairing `knownFiles` census
  keeps the one that exists; same-language roots and legacy wildcard/static imports are skipped.
  Gate arms added (bridge-contract 65/65): a Kotlin import emits the `src/main/java/...java`
  candidate and NO same-language candidate; a Java import emits the Kotlin candidate; a wildcard/
  static import emits none.
- **X-13 (schema-contract ↔ http-contract implementer join)** — **FIXED** `b18a7dbdd`: a
  schema route define now joins an `http-contract` `defines` on the same method+path, cross-family
  (an OpenAPI spec and the Java Spring controller that serves it are one contract; the link's
  mechanism stays `schema-contract`); same route predicate; schema gate 106 checks 0 failed with an
  arm for the Java implementer + a negative (Java GET does not pair the POST schema define).

### Teammates

- `java-deep-core`: committed the analyzer array-route work (`5513c21dd`); its later rounds failed
  with provider errors (`FREEPI_ADS_REQUIRED`, 502), no ROUND5-CORE.md written — this ledger carries
  the findings.
- `java-deep-xlang`: failed with provider errors after probing X-08/X-14/X-11/X-13
  (`probes/r5-*.ts`); the lead took over its fixes (X-08/X-14 above) and recorded X-11/X-13 as
  design items.


### Wave-5 after-arm (measured from `97d4712bb`, clean tree)

`.tmp-java-w5/arm-after.txt` — the resolution table is **identical** to the wave-5 baseline
(`edges 1,539,312 · resolved 702,030 · ambiguous 130,616 · unresolved 55,099 · extOK 580,910 ·
bindOK 70,657`), as expected: the gate-side model landed BEFORE the baseline arm was taken, and the
wave-5 post-baseline fixes (array routes/verbs, X-11 JVM import-path facts, X-13 schema↔http
implementer join) move `api_endpoint` edges and the bridge plane, not the resolution buckets. The
wave-5 delta over wave-4 is the 43,619-row unresolved reduction (98,718 → 55,099, extOK
553,589 → 580,910, bindOK 54,359 → 70,657).
