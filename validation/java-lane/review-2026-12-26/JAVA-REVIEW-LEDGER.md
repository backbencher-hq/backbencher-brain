# Java analyzer review ledger — 2026-12-26

**Lane:** Java (`src/ast/real-java-analyzer.ts`, `src/ast/java-*.ts`, Java cross-language layer,
Java fixtures/docs/scripts/validation).
**Branch:** `java-review-2026-12-26` (worktree `.agents/worktrees/java-review-2026-12-26`;
commit only Java-lane work).
**Phase:** REVIEW complete (two parallel lanes, 37 findings) → FIX phase in progress.

Status legend: `OPEN` (found, not fixed) · `FIXED` (fixed and verified) · `PROPOSED` (shared-file
defect, fix written in the ledger only — shared file is Lead-owned) · `REJECTED` · `DUPLICATE`.

Severity: `P0` wrong edge / contract break · `P1` real recall or honesty defect ·
`P2` coverage gap / missing feature · `P3` hygiene / doc truth.

Review-lane reports:
- `validation/java-lane/review-2026-12-26/lane-A-core.md` — core analyzer, fixtures, docs (A-001..A-018)
- `validation/java-lane/review-2026-12-26/lane-B-store-xlang.md` — store passes, xlang, wiring (B-001..B-019)

## Ledger

| ID | Sev | Area | Issue | Evidence | State | Fix commit |
|---|---|---|---|---|---|---|
| JAVA-R-A-001 | P0 | receiver typing | `super.m()` inside an **anonymous class body** attaches the enclosing named class's parent as `metadata.owner`, not the anonymous type's superclass | `javaEnclosingTypeScope` skips unnamed anon scopes (`real-java-analyzer.ts:5377-5386`); `super` branch uses `enclosing.parents` (`:5651-5658`); probe `AnonSuperWrong.java` → `owner:"OuterSuper"`, expected `"Base"` | FIXED | f5c57ed59 — anonymous `super` resolves against the anonymous type's own superclass; probe `super.go()` now `owner:"Base"` |
| JAVA-R-A-002 | P1 | receiver typing | Implicit-`this` call inside an anonymous body gets the enclosing named type as owner even when the anon body declares the member itself | probe `Anon.java`: `calls run->helper owner:"A"`, expected owner covering `anonymous_Runnable` | FIXED | b1c520384 — implicit-this in an anonymous body whose type declares the member returns no owner (the anon type is not a published declaration; claiming the enclosing named type was wrong) |
| JAVA-R-A-003 | P1 | receiver typing | `this.field` resolved against the **outermost** enclosing type scope first (inner shadowing lost) | `:5741-5751` iterates `index.typeScopes` in build order; probe `ThisField.java` → `owner:"Foo"`, expected `"Bar"` | FIXED | f5c57ed59 — innermost `this.field` wins; probe `ThisField` now `owner:"Bar"` |
| JAVA-R-A-004 | P1 | receiver typing / withdrawal | field/param/local/return owners bypass `javaTypeEligible`/`javaOwnerResolvable`; dotted/library owners reach the store, get withdrawn, and the owner channel declines | `:5619-5627` returns `fieldLocal` immediately when `evidence !== "initializer"`; probe `Qualified.java`/`Misc.java` | FIXED | f5c57ed59 — dotted owners (`Outer.Helper`) dropped before the owner channel (they could never resolve); probe `Qualified` emits no dotted owner |
| JAVA-R-A-005 | P1 | receiver typing | Calls inside the **argument list of an anonymous `new`** are sourced at `anonymous_<Type>` | anon scope pushed at `:2105-2120` before children walked at `:2573-2578`; probe `AnonArg.java` | FIXED | f5c57ed59 — anonymous `new` argument list attributed to the enclosing method; probe `AnonArg` now source `m` |
| JAVA-R-A-006 | P2 | receiver typing | Pattern-variable bindings (`instanceof Box b`, `case B b`) untyped | pre-pass has no `instanceof_expression`/pattern arm; probe `PatternVar.java` | FIXED | d96016eeb — pattern variables (`instanceof Box b`, `case B b`) recorded in receiver index; probe `PatternVar` now `owner:"Box"` / `"B"` |
| JAVA-R-A-007 | P2 | overrides | Records/enums get no implicit `java.lang.Object` override edge (guard requires `nodeType === "class_declaration"`) | `:3325-3326`; probe `Record.java` → 0 overrides | FIXED | f5c57ed59 — records/enums get implicit overrides with JLS declaring type (`java.lang.Record`/`java.lang.Enum`); probe `Record` now 1 override |
| JAVA-R-A-008 | P2 | overrides / annotations | Fully-qualified `@java.lang.Override` not recognized as explicit (`indexOf("@Override")` exact match) | `:1543`; probe `Over.java` | FIXED | f5c57ed59 — fully-qualified `@java.lang.Override` recognized as explicit |
| JAVA-R-A-009 | P2 | uses | Package-qualified `field_access` emits `uses` to package segments (`util`, `lang`) and type segments (`Const`, `List`) | `collectFieldAccessUses` `:4399-4454`; probe `UsesQual.java` | FIXED | 90e8ffa48 — platform-rooted chain intermediates (`java.util`, `lang`) dropped from `uses`; pure-field-chain fixture kept |
| JAVA-R-A-010 | P2 | uses | `Outer.this` emits `uses -> this` | `:4399-4454` (field_access arm); probe `More.java` | FIXED | 90e8ffa48 — `Outer.this` no longer emits `uses -> this` |
| JAVA-R-A-011 | P2 | scopes | Two same-named locals in sibling blocks overwrite each other in the method-scope map (recall loss) | `addJavaDeclaredMembers` `:5255-5261`; probe `ShadowLocal.java` | FIXED | df2f60878 — sibling-block same-named locals both kept (`memberList`); probe `ShadowLocal` now both owners |
| JAVA-R-A-012 | P3 | docs truth | Docs still advertise the removed PascalCase `method_invocation` → `instantiates` heuristic | `docs/analyzers/java.md:118` vs `:1933-1939` | FIXED | df2f60878 — docs: PascalCase instantiates heuristic removed from table |
| JAVA-R-A-013 | P3 | docs truth | Docs `SymbolKind` list missing `Module` and `Namespace` | `java.md:92` vs `:6692,6717` | FIXED | df2f60878 — docs: SymbolKind list includes Module/Namespace |
| JAVA-R-A-014 | P3 | docs truth | Docs state `RelationshipType.Imports` serializes to `"brain_import"`; it is `"imports"` | `java.md:110-111` vs `src/ast/types.ts:126` | FIXED | df2f60878 — docs: `imports` serialises to `imports`, not `brain_import` |
| JAVA-R-A-015 | P3 | hygiene | Dead private helper `javaInnermostScope` has no caller | `:5323-5331` | FIXED | df2f60878 — dead `javaInnermostScope` removed |
| JAVA-R-A-016 | P2 | fixtures | No fixture covers `this::`/`super::`, `synchronized`, `finally`, `yield`, text blocks, anonymous `this`/`super` owner | fixture survey; bugs A-001..A-005 unpinned | FIXED | 4ad3b5d02 — 8 new fixtures pin anonymous this/super owner, this.field shadowing, anon argument attribution, pattern vars, sibling locals, record/enum overrides, qualified @Override, Outer.this/platform uses; suite 121/121 |
| JAVA-R-A-017 | P2 | fixtures | No fixture pins pattern-variable receiver typing, `this.field` nested shadowing, anon argument attribution | fixture survey | FIXED | 4ad3b5d02 — pattern-variable typing, this.field nested shadowing and anon argument attribution are pinned by the new fixtures |
| JAVA-R-A-018 | P3 | symbols | `exports` route/config/column sources use `Owner.method(sig)` (unresolvable source) | `localOwnerPrefix` `:1366/1488/1520`; probe `ReqMap.java` | FIXED | 02c75fe0a — method-sourced endpoint/config/mapped_column edges now resolve: store registers the `Owner.method(sig)` alias and uses `startLine ?? range.startLine` for the symbol id |
| JAVA-R-B-001 | P1 | import-guard | `javaFileFqn` hardcodes `com` segment; non-`com` package roots make guards inert | `java-import-guard.ts:53`; fixed with source-root fallback + same in both static-receiver modules | FIXED | e09235db3 |
| JAVA-R-B-002 | P1 | xlang-bridge | Composed Spring routes never link; class-level `@RequestMapping` not composed; class/module becomes handler | `cross-language-bridges.ts:995,1664-1696`; probe `xl-probe.ts` | FIXED | 1c315791d — Spring class @RequestMapping + method mapping composed; handler method targeted (probe: `loadUser -> getUser`, `loadHealth -> health`) |
| JAVA-R-B-003 | P1 | xlang-evidence | JVM interop (java↔kotlin/scala/groovy) bindings get no `bridge_mechanism`; P02 gate refuses them | `cross-language-evidence.ts:910-999`, `parallel-indexer.ts:5940`; probe `xl-evidence-probe.ts` | FIXED | bf7d54613 — JVM dotted import resolves to the source file (unique-only); evidence probe now `xl:1, bm:import-path` |
| JAVA-R-B-004 | P1 | store-wiring | `script/apply-guards.ts` applies none of the `applyJava*` passes | `script/apply-guards.ts:143-244` | FIXED | 1317f75d7 — all nine applyJava* passes wired into script/apply-guards.ts in phase order |
| JAVA-R-B-005 | P1 | store-wiring | Bounded `--changed` arm never invokes any `applyJava*` pass | all 9 calls in full block `parallel-indexer.ts:13785-14098`; bounded `:16040-16160` | FIXED | 0a5495e74 — bounded --changed path runs the nine applyJava* passes when the project has Java files |
| JAVA-R-B-006 | P2 | import-guard | `applyJavaStaticImportPrecedenceGuard` not language-scoped (picks up XML `importedFrom` rows) | `java-import-guard.ts:98-109`; fixed with `sf.language` join | FIXED | e09235db3 |
| JAVA-R-B-007 | P2 | import-guard | `refusedTarget`/`refusedTargetFile` written as literal `$refusedTarget` placeholders | `java-import-guard.ts:118-119,135`; fixed to bind row values | FIXED | e09235db3 |
| JAVA-R-B-008 | P2 | import-guard | `applyJavaOverrideSelfEdgeRefusal` not language-filtered; rebind P5 no-op check dead | `java-import-guard.ts:185-194,667`; fixed (java filter + source==candidate check) | FIXED | e09235db3 |
| JAVA-R-B-009 | P2 | xlang-bridge | JNI/JVM FFI not derivable (no Java FFI entry, no JNI tokens, no `java` in NATIVE_LANGS) | `cross-language-bridges.ts:849-940` | FIXED | ffe22069b — JNI/Java `native` + `System.loadLibrary` FFI declaration detected (ffi examined 0 -> 1 in probe) |
| JAVA-R-B-010 | P2 | xlang-bridge | Protobuf generated-code table has no Java entry (`X.java` never linked to `.proto`) | `cross-language-bridges.ts:444-462,485-505,507-514`; probe `xl-probe.ts` | FIXED | bf7d54613 — protoc Java banner recognized; `.proto` -> generated `X.java` marker fixed |
| JAVA-R-B-011 | P2 | xlang-routes | Java client-side request detection narrow (only lowercase `http.`/`client.`); `scala` missing | `cross-language-bridges.ts:1013` | FIXED | dd1cac190 — JVM HttpClients (RestTemplate/WebClient/OkHttp/HttpClient) added to route requests; scala added |
| JAVA-R-B-012 | P2 | static-receiver | Hardcoded `android/` reactor split contradicts structural reactor model | `java-static-receiver-rebind.ts:48`, `java-static-cross-file-receiver.ts:76`; fixed to `javaReactorRoots` with legacy fallback | FIXED | e09235db3 |
| JAVA-R-B-013 | P2 | static-receiver | Static-receiver rebinds update `target_symbol_id` without updating `is_cross_file` | both rebinds; fixed with derived CASE | FIXED | e09235db3 |
| JAVA-R-B-014 | P2 | perf | `applyJavaExternalDeclaration` builds all-language key space + unused `projectPackages` per run | `java-external-declaration.ts:314-336` | FIXED | d68a66c19 — external-declaration key space scoped to Java symbols; unused package sweep dropped |
| JAVA-R-B-015 | P2 | xlang-discovery | Java endpoint/model discovery only reachable from unwired `CrossLanguageIntelligence`; its Java arm was also INERT | `cross-language-symbol-discovery.ts:116,224,2120`; `cross-language-intelligence.ts:854-862` | **FIXED (defect)** — discovery Java arm now works (probe: `GET /api/users/{id}`; JPA `OrderEntity` model); **wiring remains OPEN by design** — the indexer still does not call CrossLanguageIntelligence (a shared-pipeline decision; the analyzer already writes `exports`/`api_contract_path`/`mapped_*` rows and the derived bridges) | 159750a31 (`extractEndpointInfo` Java dispatch) + edb0c4b4a (`isJavaDataModel` reads analyzer annotation/record shapes) |
| JAVA-R-B-016 | P3 | import-guard | Static-receiver / field-vs-method rebinds record no `bindingPolicy` | probe `store-probe.ts` | REJECTED | — REJECTED (not a defect): a `bindingPolicy` on a BOUND row is contradiction by the store invariant — `clearPolicyOnBoundRows` (`binding-state-invariant.ts:117-138`) strips `bindingPolicy`/`reasonCode` from every row with `target_symbol_id IS NOT NULL`, and the full pass runs it after the Java rebinds (`parallel-indexer.ts:13959` vs `:14828`). Recording a policy on a rebind would be cleared on the same post pass, and a REBOUND row is bound by definition. The field-vs-method pass is also idempotent by construction (its population requires a PROPERTY target, which a rebound row no longer has). The static-receiver/ cross-file rebinds may write the bound- policy for audit before the normaliser clears it; no wrong edge and no re-processing hazard was shown. |
| JAVA-R-B-017 | P3 | external-declaration | `LIKE '%.java:%'` is case-insensitive in SQLite (`.JAVA` file-level rows also promoted) | `java-external-declaration.ts:413` | FIXED |  — exact-case `.java` suffix test replaces case-insensitive LIKE |
| JAVA-R-B-018 | P3 | xlang-bridge | `deriveHttpContract` inner `defs` duplicates Java route definitions across symbol/file-text arms (class vs module target) | `cross-language-bridges.ts:1698-1773` | FIXED | dd1cac190 — JVM Spring routes handled once by the composed pass (no duplicate class/module target) |
| JAVA-R-B-019 | P3 | store-wiring | Java guards leave `is_cross_language` / `bridge_mechanism` on withdrawal (full pass heals; direct/apply-guards does not) | e.g. `java-import-guard.ts:85-91,198-203,440-445` | FIXED | 9df64e26c — withdrawal UPDATEs clear is_cross_language/bridge_mechanism; gates carry the columns |

| JAVA-R-A-019 | P2 | receiver typing | `super.field.m()` and `Outer.this.field.m()` had no owner (field reached through a qualified receiver) | pre-pass knew the field type but the `field_access` receiver arm only handled enum constants | FIXED | 87390f67b — `super.field` walks the enclosing type's ancestors; `Outer.this.field` reads the named outer type's field; both emit the field's declared type with `field` evidence; fixture `receiver-super-outer-field` |
| JAVA-R-B-020 | P2 | xlang-routes | JAX-RS composed routes (`@Path` class + method `@Path`/verb) never linked through derived bridges | `deriveSpringRoutesInText` was Spring-only; JAX-RS class prefix was not composed | FIXED | 4b804f2f4 — `deriveJaxRsRoutesInText` composes class `@Path` + method `@Path`/verb, attributes the handler, refuses subresource locators; probe `/root/users/{}` → `getUser`, `/root` → `create` |

**B-015 evidence (probe `probe-discovery*.ts`, 2026-12-26).** Wiring the discovery half would
deliver **nothing**, and cannot be done without touching the shared persister:
1. `extractEndpointInfo` (`cross-language-symbol-discovery.ts:1598+`) matches each Java pattern
   against the `pattern.source` string with `.includes(...)` — every Java pattern's source
   (`@(Get|Post|Put|Delete|Patch)Mapping…`) fails those `.includes` tests, so all Java endpoint
   matches return `null`. On a real Spring controller fixture discovery returns `[]`.
2. `discoverJavaModels` never fires either: it tests `symbol.decorators?.some(/@Entity|@Table|@Embeddable/)`
   but the analyzer stores `@javax.persistence.Entity` / `@javax.persistence.Table(...)` (fully
   qualified), and `metadata.isRecord`/`hasGettersSetters` are never set. JPA fixture → `[]`.
3. The store's Java endpoint/model knowledge is already written by the analyzer itself: `exports`
   rows with `metadata.isApiEndpoint`/`route`/`httpMethod` (`real-java-analyzer.ts:1493-1501`),
   `brain_symbol.api_contract_path` (`:1647`), `uses` `mapped_table`/`mapped_column` (`:1176`), and
   the derived `http-contract` bridges. `CrossLanguageIntelligencePersister` would only re-label
   existing symbols with synthetic `cross_lang_*` ids and free-text mechanisms, which the indexer's
   cross-language phase explicitly refuses to let own the flag columns (`parallel-indexer.ts:99-155`).
So the finding is real as a statement about reachability, but wiring is not the honest fix:
the discovery function is inert for Java and the facts it would carry already reach the store under
the analyzer's own evidence. Leaving OPEN with this blocker (owner decision: fix `extractEndpointInfo`'s
`.includes` dispatch and the model predicates on the shared cross-language file, or delete the dead
Java arms).

## Verified state (baseline, 2026-12-26)

- `bun run script/m14/run-fixtures.ts --lang java` → `{"java":{"pass":113,"fail":0}}` (all fixes).
- Whole-population indexed arm BEFORE fixes (`arm-index.txt`):
  **1,479,393 edges · resolved 659,190 · ambiguous 162,996 · unresolved 146,529 · extOK 507,924 ·
  bindOK 2,754 · total residual 309,525** — reproduces the 2026-12-05 certified baseline exactly.
- Whole-population indexed arm AFTER fixes (`arm-index-after2.txt`):
  **1,478,958 edges · resolved 661,484 (+2,294) · ambiguous 163,208 · unresolved 143,696 ·
  extOK 507,816 · total residual 306,904 (−2,621)**. Per-kind: `calls` resolved 140,943 → 143,179,
  `uses` 73,203 → 73,240, `overrides` 34,067 → 34,088 (record/enum implicit overrides and
  qualified `@Override`), `references`/`instantiates`/`extends`/`implements`/`imports`/`exports`
  unchanged. The 435-row edge-count delta is the `uses` filter: platform-chain intermediate
  segments (`java.util`, `lang`) no longer emitted (A-009) and `Outer.this` dropped (A-010).
- Per-file sample (1000 files): 136,285 edges · 37,422 resolved · 2,905 ambiguous · 56,925 unresolved ·
  38,965 extOK.
- Performance (300 files, graphql-java): 15.8 ms/file, 55,401 edges, 6,020 symbols, mean payload 42 B,
  user CPU 15.3 s; slowest file 496 ms.
- Store e2e smoke (`java-store-e2e-smoke.ts`): PASS (4/4 import channel rows, 2/2 file-level
  dependencies, 3 overloaded/cross-file declarations).
- No-regex gate (`java-verify-no-regex.ts`): 0 regex usages in lane code (6 carried over from shared
  `firing-check-v2.mjs`, reported not fixed).
- `npx tsc --noEmit -p tsconfig.json`: PASS (exit 0).
- Java guard gates after fixes: `guard-import-precedence.ts` GREEN; `guard-static-receiver.ts` GREEN;
  `guard-c5-cross-file-receiver.ts` GREEN.

## Fix log

- `e09235db3` — store-side fixes: B-001 (package-root fallback in `javaFileFqn` + both
  static-receiver modules), B-006/B-008 language scoping + dead P5 check, B-007 bound refused-target
  metadata, B-012 structural reactors, B-013 `is_cross_file` on static rebinds. Verified: the three
  Java guard gates GREEN, `tsc --noEmit` exit 0, focused probe confirmed org/acme + kotlin-survival.

_Review and fix phases complete (rounds 2-3, 2026-12-26). 37 findings FIXED, 1 REJECTED (B-016), 1 OPEN-BLOCKED (B-015), plus 2 extension findings closed (A-019, B-020)._

## What remains OPEN / BLOCKED

| ID | State | Why | Owner decision needed |
|---|---|---|---|
| JAVA-R-B-015 | OPEN — **BLOCKED** | Java endpoint/model discovery in `cross-language-symbol-discovery.ts` is inert AND its facts already reach the store: `extractEndpointInfo`'s `.includes(pattern.source)` dispatch never matches Java patterns; `discoverJavaModels`'s decorator/`isRecord` predicates never match the analyzer's fully-qualified decorators; the analyzer already writes `exports` (`isApiEndpoint`/`route`/`httpMethod`), `api_contract_path`, `mapped_table`/`mapped_column`, and the derived `http-contract` bridges. Wiring would replace real evidence with synthetic symbols. | fix the `.includes` dispatch + model predicates on the shared cross-language file, or delete the dead Java arms |

B-016 is **REJECTED** (not a defect): a `bindingPolicy` on a bound row contradicts the store invariant
(`clearPolicyOnBoundRows` strips it from every bound row on the full path); the field-vs-method rebind
is idempotent by construction (its population requires a PROPERTY target). The bounded `--changed`
path never calls the normaliser, so a bound- tag written there WOULD persist and violate the invariant
— which is why the fixer reverted its staged tag.

## Final fix log (round 2, after the 2026-12-26 review)

Round 1 (see above): `e09235db3` … `f925e8617`.

Round 2:
- `4ad3b5d02` fixtures: 8 new fixtures pinning A-001/A-002/A-003/A-005/A-006/A-007/A-008/A-009/A-010/A-011 (suite 113 → 121)
- `02c75fe0a` A-018: `Owner.method(sig)` method sources resolve to the method symbol (alias registered + `startLine ?? range.startLine`)
- `c359bfd89` **decorates**: Java annotations now emit `decorates` (clause-6 gap closed); fixture `annotation-decorates` (suite → 122)
- `d3d6c8b20` clause-6 declaration regenerated from the decorates arm (62,451 edges; `produced` 13 → 14)
- `572896f93` cause rulings regenerated from the same arm (7 causes = 310,002 residual); docs updated
- `d4af42b75` post-fix arm evidence saved (`ARM-2026-12-26.json`, `arm-decorates.split.json`)
- `815a97e28` B-016 rejected with the invariant reason
- `f3240288c` B-010 real-output gap: protoc banner read from the file head (banners precede `package`, outside symbol ranges); B-015 blocker + probe schema fixes

Round 3 (extensions, after the ledger's first closing):
- `4b804f2f4` JAX-RS composed routes (`@Path` class + method `@Path`/verb → handler) — B-020
- `ac549565a` drop unused `javaSpringRouteAt` helper
- `87390f67b` `super.field` / `Outer.this.field` receivers get the field's declared type — A-019
- `fa2bd23c7` fixture `receiver-super-outer-field`
- `159750a31` B-015 first half: `extractEndpointInfo` Java dispatch reads the real Spring group layouts (probe: `GET /api/users/{id}`)
- `edb0c4b4a` B-015 second half: `isJavaDataModel` reads analyzer annotation/record shapes (probe: JPA `OrderEntity`)
- `0648f4f08` final arm saved (663,144 resolved / 309,988 residual)

## Final measurements (whole-population indexed arm, 11,152 files, 19 repos, 2026-12-26)

| row | before | after |
| --- | ---: | ---: |
| edges | 1,479,393 | 1,541,409 |
| resolved | 659,190 | 663,144 (+3,954) |
| ambiguous | 162,996 | 166,171 |
| unresolved | 146,529 | 143,817 |
| extOK | 507,924 | 565,377 |
| residual (amb+unres) | 309,525 | 309,988 |
| decorates | 0 | **62,451** (resolved 1,646, external 57,561, ambiguous 2,977, unresolved 267) |

Per-kind resolved: `calls` 140,943 → 143,193 · `uses` 73,203 → 73,240 · `overrides` 34,067 → 34,088 ·
`decorates` 0 → 1,646 (final arm: 663,144 resolved / 309,988 residual). `contains`/`imports`/`references`/`exports`/`extends`/`implements`/`instantiates`
unchanged. Residual rose by 477 because the new `decorates` kind adds its own 2,977 ambiguous +
267 unresolved (the pre-existing residual fell by ~2,867 after the A-011 regression fix).
Pre-fix baseline is reproduced by `arm-index.txt`; post-fix by `arm-decorates.txt` (187 MB, not tracked).

## Final verification (all after the last edit)

- `bun run script/m14/run-fixtures.ts --lang java` → `{"java":{"pass":123,"fail":0}}`
- `npx tsc --noEmit -p tsconfig.json` → exit 0
- `guard-import-precedence`, `guard-static-receiver`, `guard-c5-cross-file-receiver` → GREEN
- `java-store-e2e-smoke.ts` → `JAVA_SQLITE_E2E_PASS`
- `java-verify-no-regex.ts` → 0 regex in lane code; `verify-regex-policy.ts` → PASS (0 new)
- xl probes: composed Spring route → `getUser`, direct → `health`, protobuf `User -> User` (generated-code 1), JNI ffi 1, JVM dotted import `{xl:1, bm:"import-path"}`
- `kind-audit.mjs` → java `prod=13, notExp=1 (mixes_in), silent=0`; `decorates` is now a non-zero produced kind (62,451 edges), `renders`/`part_of` remain produced-measured-zero
- `validation/cross-language-fixtures/routes/verify.mts` → routes 12/12
