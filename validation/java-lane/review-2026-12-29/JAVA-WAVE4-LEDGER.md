# Java analyzer — WAVE-4 ledger (2026-12-29)

**Branch:** `java-wave4-2026-12-29` · **Worktree:** `.agents/worktrees/java-wave4-2026-12-29`
**Base:** `main` at `a6f924306` (after wave-3 merge `f2a3f2c30`).

Previous ledgers (all in main): `review-2026-12-26/JAVA-REVIEW-LEDGER.md` (round 1),
`review-2026-12-26/JAVA-ROUND2-LEDGER.md` (round 2), `review-2026-12-26/JAVA-WAVE3-LEDGER.md`
(wave 3). Reports: `ROUND2-CORE.md`, `ROUND2-XLANG.md`, `ROUND3-CORE.md`, `ROUND3-XLANG.md`.

**Mission of this wave:** work Java to as close to perfect as evidence allows — every relationship
type (`calls`/`uses`/`references`/`extends`/`implements`/`overrides`/`instantiates`/`imports`/
`exports`/`decorates`/`contains`), the unresolved / absent / unexplained / ambiguous populations,
and Java's cross-language relationships with every other language.

## Baseline (measured at wave start, 2026-12-29)

- Java fixtures **125/125** · `tsc --noEmit` exit 0.
- Whole-population indexed arm (`.tmp-java-w4/arm-before.txt`): edges 1,539,312 · resolved **663,891** ·
  ambiguous 167,122 · unresolved **140,142** · residual 307,264 · extOK 565,377 · bindOK 2,780.
  Per kind resolved: calls 143,197 · uses 73,919 · references 134,940 · decorates 1,646 · instantiates
  7,414 · exports 10,745 · extends 2,350 · implements 3,913 · overrides 34,088 · contains 160,970 ·
  imports 90,709.
  Per kind unresolved: calls 88,071 · references 42,993 · imports 5,861 · uses 2,059 · instantiates
  857 · decorates 121 · implements 93 · extends 82 · exports 5.
  Owner channel: 265,562 owner rows · resolved 160,180 · declined 105,382 (ownerAbsent 86,022 ·
  sameKindDuplicate 13,568 · inherited 9,906 · noMember 7,466 · ownerAmbiguous 6,478 ·
  chainAmbiguous 5,416).

## Work items carried from wave 3 (open)

| ID | Sev | Area | Item | State |
|---|---|---|---|---|
| JAVA-W3-X-010 / R2-L-008 | P2 | xlang perf | bounded-path read narrowing — rejected as unsafe in wave 3 (withdrawal is endpoint-scoped); needs shared design | OPEN |
| JAVA-W3-X-006 | P2 | bridge facts | Java gRPC new-plane extraction — convention name-guess the contract refuses; needs generated-code binding or candidate fact | OPEN (design) |
| JAVA-W3-C-004 | P2 | receiver typing | library fluent chains have no safe analyzer owner (no JDK signature table) | OPEN (design) |
| JAVA-W3-C-005 | P3 | receiver typing | nested `Outer.Inner` receiver leaf when in-file unique | OPEN |
| JAVA-R-B-015 | P2 | xlang discovery | endpoint/model discovery wiring — shared decision | BLOCKED |

## New wave-4 items

### JAVA-W4-L-001 (lead, P1) — library-owner rows: the receiver-position import claim
**Finding.** The largest unresolved class is the owner channel's `ownerAbsent` (86,022 rows). On a
500-file sample of `.tmp-java-w4/arm-before.txt`, 6,169 `ownerAbsent` rows have an owner; **2,662 of
them name an owner type the file single-type-imports from an EXTERNAL specifier** (1,431 JVM, 1,231
non-JVM: `org.eclipse.swt.widgets.Text`, `org.jetbrains...`, etc). The analyzer publishes the owner
(`Text`) and the import (`org.eclipse.swt.widgets.Text`) but no claim, so the row stays NULL.

**Contract that exists.** `metadata.receiverImport = { specifier, binding }` on a member-leaf row
accessed on an imported receiver is a live claim kind: `incoming-rule.ts externalClaimOf` → 
`importedBinding` with `position: "receiver"` → `verifyImportedBindingClaim` from the run's own
import evidence → **`bindingVerified`** (bindOK; never folded into `resolved`). JS and Python emit
it; Java does not. Verified with `classifyEdge`: receiver claim on `getText` → `bindingVerified`;
target==binding → `bindingRefuted`; unimported specifier → `bindingRefuted`.

**Action (assigned to java-deep-core):** emit `importedBindings`/`module` on external single-type
import edges, and `receiverImport` on the use row when the owner is a single-type-imported external
type, target is a plain member leaf, project index complete, and the project does NOT declare the
owner. Fail-closed: a project-declared owner type is never claimed.

### JAVA-W4-L-008 (estimate) — receiver-import claim population
On a 600-file sample of owner-bearing unresolved rows: 7,335 owner rows, **3,366 (45.9%)** are
claimable by the receiver-import rules (owner single-type-imported from an external specifier,
file does not declare the owner, target is a plain member leaf distinct from the owner, and the row
is a dotted call or a field-access read): ownerAbsent 2,705 · noMember 384 · chainAmbiguous 147 ·
ownerAmbiguous 130. Extrapolated over the 86,022 ownerAbsent + 7,466 noMember +
5,416 chainAmbiguous + 6,478 ownerAmbiguous rows this is the single largest honest movement
available on the lane (bindOK, not resolved — the claim is verified against the file's own import
evidence).

### JAVA-W4-L-007 (verification, uses side) — `receiverImport` covers field-access reads too
`import org.eclipse.swt.events.MouseEvent;` + `void mouseUp(MouseEvent e) { int x = e.x; int y = e.y; }`
on an indexed store: the `uses` rows carry `owner=MouseEvent` + `receiverImport`, `target_basis='external'`.
This is the `uses` half of the same class (`uses` unresolved 2,059; top targets `y` 252, `x` 251,
`width` 162, `height` 151 — all SWT field reads on imported external types).

### JAVA-W4-L-006 (lead, P2) — store did not know `receiverImport` (fixed)
After the receiver-import claim landed, the probe showed the store left the row
`target_basis='unresolved'` while the gate classified the same claim `bindingVerified` (bindOK): the
store's refusal/declared-external statements knew `importedBinding` but not `receiverImport`.
Fixed `0fe3e4eeb` in `parallel-indexer.ts`: the P02 `refused-external-claim` disjunct and the
`declared-external-import` statement now treat `receiverImport` exactly like `importedBinding` (refuse
a name binding; after the owner channel declines, declare the row external). Probe: `getText` row
now `target_basis='external'`, `isExternalTarget=1`, `target_symbol_id NULL`.

### JAVA-W4-L-005 (verification, receiver-import claim) — gate classifies the claim
On a 2-file git corpus (`import org.eclipse.swt.widgets.Text; Text f; f.getText()` + a colliding
`org.use.Text`), after `3115454ea` + `eaab94f09`: the `calls` row reads `bindingVerified`
(`bindOK`), and the row is NOT bound (owner channel declines on `receiverImport`). Dump marker-set
`argumentCount+callSiteStartIndex+javaCallExpression+owner+ownerEvidence+receiverImport+...`
`1 bindOK / 0 extFAIL`.

### JAVA-W4-L-004 (lead, P1) — a receiver-imported external type is NOT a same-named project class
**Finding (found by probe while verifying W4-L-001).** With `import org.eclipse.swt.widgets.Text;`
(a JDK/external type) and a project class `org.use.Text`, the owner channel bound
`f.getText()` to the PROJECT `org.use.Text:getText` — a wrong edge. JLS 6.4.1: a single-type
import shadows a type of the same simple name in the compilation unit, so the receiver is the
imported external type. The mistake is the one the owner channel exists to prevent, caused by the
owner channel itself (`owner: "Text"` + `byName` resolving the project class).

**Fix `eaab94f09`.** `member-owner-resolution.ts`: a row carrying `metadata.receiverImport`
declines in the owner channel (`ownerNotInPopulation`) instead of binding a same-named project
class; mirror in `script/m14/owner-channel.ts` (`ownerChannelVerdict` returns declined/ownerAbsent
when `receiverImport` is set); gate passes the flag. Probe `.tmp-java-w4/recv-probe.mts`: before
the fix `target_symbol_id` = project `Text:getText`; after: NULL (row keeps the claim; the
`receiverImport` claim is verified by the arbiter as `bindingVerified`/bindOK, never resolved).

### JAVA-W4-L-003 (lead, P2) — gate did not model the store's `r1-imported-from` (fixed)
The store resolves a row by exact qualified name when the analyzer's `metadata.importedFrom` names
a project declaration (wave-3 `r1-imported-from`, plus the guard's re-bind). The gate had no model
of it (`grep importedFrom script/m14/` → nothing), so rows production resolves read ambiguous or
unresolved in the instrument. Measured on a 600-file sample of `.tmp-java-w4/arm-before.txt`:
2,447 non-resolved rows carry `importedFrom` — references ambBoth 1,802 · instantiates ambBoth 352
· extends ambBoth 93 · decorates ambDeclOnly 42 · references unresolved 39 · bindingVerified 115.
Examples: `CompareObjectsSettings.OutputType` (nested in a project class, ambiguous by name) whose
`importedFrom` is the exact `org.jkiss.dbeaver.tools.compare.simple.CompareObjectsSettings.OutputType`.
Fixed `5a2aef5e3`: `classifyEdge` gains an `importedFromChannel` (checked after the owner channel,
before the claims — the same precedence the store has); the gate computes it from its own
qualified-name key space (`projectDecl` holds qualified names as keys) and passes it; three
self-test control arms added; `verifiedBy: "importedFrom"`; the gate now also discloses the channel
count. Evidence: a 2-file git corpus (`Settings.OutputType` imported + referenced) runs
`importedFrom channel: 1 row(s) resolved`, `TOTAL 10 resolved 10` (before the channel the nested
target was ambiguous by name); self-test PASS; 20/30/100-file indexed arms run clean.

### JAVA-W4-L-002 (lead) — importedFrom resolution seam landed in wave 3, now exercised
`r1-imported-from` (wave-3 `6e12d2f20`) resolves ambiguous project-imported types; wave-3's L-018
fixed the Java `package` qualifier in the project index, and L-019 made the static-import guard
re-bind to the imported class. Verified by the two-layout probes (flat + Maven) on the wave-4 base.

## Verification gates

```
bun run script/m14/run-fixtures.ts --lang java
npx tsc --noEmit -p tsconfig.json
npx tsx script/xl/verify-bridge-contract.mts
npx tsx script/xl/verify-bridge-langs.mts
npx tsx script/xl/verify-bridge-broker.mts
npx tsx script/xl/verify-bridge-schema.mts
npx tsx script/xl/verify-graph-bridges.mts
npx tsx script/xl/verify-resolution-fixes.mts
npx tsx script/xl/verify-xl-admission.ts
npx tsx validation/cross-language-fixtures/routes/verify.mts
npx tsx script/java-lane/guard-import-precedence.ts
npx tsx script/java-lane/guard-static-receiver.ts
npx tsx script/java-lane/guard-c5-cross-file-receiver.ts
npx tsx script/tools/verify-regex-policy.ts
```


## Progress snapshot (2026-12-29, mid-wave)

Commits on `java-wave4-2026-12-29` so far:
- `3115454ea` (core) — receiver-position import claim for library-owner rows (`receiverImport` +
  `importedBindings` evidence; all four owner-channel decline reasons); 3 fixtures (suite 125 → 128).
- `eaab94f09` (lead) — a receiver-imported external type is NOT a same-named project class
  (owner channel + gate mirror decline; JLS 6.4.1 shadowing) — `JAVA-W4-L-004`.
- `1f763b7e8` (core) — in-file nested `Outer.Inner` receiver resolves to its simple owner leaf.
- `5a2aef5e3` / `14135e98b` (lead) — gate models the store's `r1-imported-from` channel (+ counter,
  + 3 control arms) — `JAVA-W4-L-003`.
- `0fe3e4eeb` (lead) — store treats `receiverImport` like `importedBinding` (refused name binding +
  declared external, aligned with the gate's bindOK) — `JAVA-W4-L-006`.

Measured so far:
- Receiver-import claim population: 3,366 of 7,335 owner-bearing unresolved rows in a 600-file
  sample (**45.9%**) are claimable (ownerAbsent 2,705 · noMember 384 · chainAmbiguous 147 ·
  ownerAmbiguous 130).
- Gate-modeling gap: 2,447 of 28,098 sampled non-resolved rows carry `importedFrom` and are bound
  by production's `r1-imported-from`; the gate now models it (verified: the 2-file corpus resolves
  the nested `Settings.OutputType` target, `importedFrom channel: 1 row`).
- Fixtures 128/128 · tsc 0 · bridge-contract 34/34 · bridge-langs 81/81 · bridge-broker 37/37 ·
  graph-bridges 18/18 · resolution-fixes 48/48 · regex policy PASS · Java guards GREEN · store e2e PASS.

In flight at snapshot time (uncommitted, by the two teammates): `bridge-extract.ts` /
`bridge-extract-langs.ts` / `cross-language-bridges.ts` (Java gRPC, bounded-path read scope
`readScope`, more language coverage) — the suite above is run WITH those edits in the tree.

Still open after this snapshot: the wave-4 after-arm (whole-population) has not been measured yet;
`ROUND4-CORE.md` / `ROUND4-XLANG.md` are not written yet; merge into `main` pending.


## X-06b / X-07b (lead, after the xlang handoff)

- **X-06b** `11bb07ddf` — `extractMessageContracts` `.send(literal)` skips URL-shaped literals
  (`http://`, `https://`, `ws://`, `wss://`): a `java.net.http.HttpClient.send(URI.create("http://…"))`
  was emitting a `message-contract` fact for the URL beside the correct `http-contract` fact.
  Probe `r4-httpclient-probe.ts`: 0 mislabelled URL message facts; contract 34/34, langs 81/81.
- **X-07b** `74792a67a` — the legacy `SPAWN_CALL` now matches `ProcessBuilder(` and its candidate
  query includes `source_text LIKE '%ProcessBuilder%'`; probe `r4-legacy-java-probe.ts`
  ProcessBuilder case: 0 → 2 rows (`s18`/`s19` → `s20`), matching the Runtime.exec shape already
  emitted. New plane already had the fact (xlang X-07).

Remaining xlang handoff items, NOT done in this wave: X-11 (new-plane JVM dotted-import fact — design
needs the source-root package rule; legacy evidence already certifies the rows), X-13
(schema-contract ↔ http-contract implementer join — shared-contract design question), X-08 route
array values (analyzer single-value consistent), X-07b-adjacent legacy arms beyond ProcessBuilder.

## Wave-4 after-arm

Started clean from `74792a67a` → `.tmp-java-w4/arm-after.txt`; numbers appended when it lands.


### Wave-4 after-arm (measured from `4dd191810`, clean tree)

`.tmp-java-w4/arm-after.txt` (11,152 files, 19 repos):

| row | before | after |
| --- | ---: | ---: |
| edges | 1,539,312 | 1,539,312 |
| resolved | 663,891 | **702,030** (+38,139) |
| ambiguous (both) | 167,122 | **130,616** (−36,506) |
| ambiguous (decl) | 90,630 | **57,221** (−33,409) |
| unresolved | 140,142 | **98,718** (−41,424) |
| extOK | 565,377 | 553,589 (−11,788) |
| bindOK | 2,780 | **54,359** (+51,579) |

Per kind: `calls` resolved 143,197 → **143,172**, bindOK 305 → **51,547**; `uses` unresolved 2,059 →
**1,402**, bindOK 0 → 811; `references` resolved 134,940 → **162,970** (+28,030), ambBoth 59,180 →
32,892; `decorates` resolved 1,646 → **4,534** (+2,888), ambBoth 3,033 → 145; `extends` resolved
2,350 → **3,923**; `instantiates` resolved 7,414 → **13,077**; `implements` 3,913 → 3,929.

The outcome-key diff (same row key = `type|file|target`) shows ONLY two transitions:
`unresolved -> bindingVerified` 39,295 and `externalVerified -> bindingVerified` 11,514 (plus 403
rows present only in the after dump — the receiver-import fixture rows). No row moved to a worse
outcome. The 11,514 are JVM-library receiver calls (`MethodHandle.invokeExact`, `Consumer.accept`,
`ByteArrayOutputStream.flush`) that the generic external claim used to cover and the more specific
`receiverImport` claim now verifies against the file's own import evidence.

## Review tracks status

- **ROUND4-CORE.md** — not written (the core reviewer hit provider errors after committing its
  fixes; the committed work: `3115454ea` receiver-import claim, `1f763b7e8` nested `Outer.Inner`).
- **ROUND4-XLANG.md** — written (14 findings; 9 fixed in `4dd8a5255`; handoff X-06b/X-07b fixed by
  lead in `11bb07ddf`/`74792a67a`; X-11/X-13 open design).


## Wave-4 close (2026-12-30)

The wave-4 work is merged into `main` (merge commit `5781fcfda`; the java branch tip `aa5b5e65e`
is an ancestor of `main`, and the 0.3.2 release `a7778ecc4` is in the history).

Final wave-4 additions after the after-arm:
- `089dd54c2` (core) — implicit `java.lang` receiver-import claim (JLS 7.3): a receiver whose owner
  is in the closed `JAVA_LANG_TYPES` vocabulary gets `receiverImport { specifier: "java.lang.<Owner>",
  binding: <Owner> }`, guarded by complete index / no file-declared shadow / no project-declared
  type. Fixture `recvimportproject/ReceiverImportClaim` extended (positive `String label;
  label.length()`, negative file-local `StringBuilder`).
- `aa5b5e65e` (lead) — the arbiter accepts the JLS 7.3 implicit import: `verifyImportedBindingClaim`
  verifies `java.lang.<Binding>` without an import edge; three self-test control arms added
  (implicit ok · binding≠leaf refuted · non-implicit `java.util.List` refuted).
- `b6edc1760` (core) — ROUND4-CORE.md findings C-005..C-010 + `core-wave4-probe.ts`.
- merge resolution (lead): main's bounded-read (`touchedFileIds`) implementation kept (it landed the
  same safe read set on main); the java-side `readScope` option was dropped and the lane probes
  adapted (`r4-bounded-scope-probe.ts`, `r4-perf-probe.ts`).

Verified on the merged tree: `npx tsc --noEmit` exit 0 · Java fixtures **128/128** ·
bridge-contract 58/58 · bridge-langs 81/81 · bridge-broker 43/43 · graph-bridges 18/18 ·
bridge-flow 46/46 · resolution-fixes 48/48 · xl-admission 10/10 · routes 24/24 · Java guards GREEN ·
store e2e PASS · regex policy PASS.

Remaining after wave 4 (documented, not defects): JAVA-W4-C-007 `super`/`this` keyword edges (by
design, store classifies `refused-java-keyword-receiver`); C-008 nested `instantiates` leaf fallback
(store handled, gate unmodelled); C-009 static-member import gate narrowing; C-010 genuine
ambiguity; X-11 new-plane JVM dotted-import fact (design); X-13 schema↔http implementer join
(design); 1,077/4,951 java.lang style owners were the C-006 population.
