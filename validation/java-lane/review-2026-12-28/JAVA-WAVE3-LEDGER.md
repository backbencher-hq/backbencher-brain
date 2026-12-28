# Java analyzer — WAVE-3 ledger (2026-12-28)

**Branch:** `java-wave3-2026-12-28` · **Worktree:** `.agents/worktrees/java-wave3-2026-12-28`
**Base:** `main` at `31f76505f` (xl: bridge contract completion + release 0.3.0).

Previous ledgers (all merged in main): `validation/java-lane/review-2026-12-26/JAVA-REVIEW-LEDGER.md`
(round 1: 37 fixed, 1 rejected, 1 blocked) and `JAVA-ROUND2-LEDGER.md` (round 2: 20 fixed, plus
adjudications), with reports `ROUND2-CORE.md` / `ROUND2-XLANG.md`.

This wave works the SAME remaining items under the new two-plane cross-language model. Issue IDs
carry over (`JAVA-R2-*`) where they are the same item; new findings get `JAVA-W3-###`.

## Baseline (measured at wave start, 2026-12-28)

- `bun run script/m14/run-fixtures.ts --lang java` → `{"java":{"pass":124,"fail":0}}`.
- Bridge gates: contract 33/33 · langs 54/54 · broker 36/36 · graph-bridges 17/17.
- Whole-population arm (`.tmp-java-w3/arm-w3-before.txt`): edges 1,539,757 · resolved 663,228 ·
  ambiguous 166,667 · unresolved 141,585 · residual 308,252 · extOK 565,377. This reproduces the
  round-2 end state exactly (the 0.3.0 XL merge did not move the Java lane's gate numbers).
- Owner channel model: 266,424 rows carried `metadata.owner`; resolved 159,561; declined 106,863 —
  ownerAbsent 86,520 · kindAmbiguous 969 · ownerAmbiguous 6,384 · chainAmbiguous 5,416 ·
  noMember 7,574 · sameKindDuplicate 13,585 · inherited 9,905 · direct 136,071.
  Of the ownerAbsent rows, **10,667 would resolve by name** in the name model — the C-005 class.

## Work items

| ID | Sev | Area | Item | State |
|---|---|---|---|---|
| JAVA-R2-C-005 | P1 | owner channel | library-typed receiver owners withdraw ~10,667 name-resolvable rows (86,520 `ownerAbsent`) — decide + implement with the gate mirror | **ADJUDICATED — NOT A DEFECT (keep the withdrawal)** — proof below |
| JAVA-R2-C-006 | P2 | receiver typing | fluent chains on library types have no owner (12k ambiguous calls) — after C-005 measurement | PENDING |
| JAVA-R2-L-016 | P2 | owner channel | `kindAmbiguous` `uses` rows (~969): field+method name clash; analyzer's `isBareRead`/`isFieldAccess` already states the read — add `memberKind` narrowing to channel + gate mirror | FIXED `aefbb8120` — read-flag narrowing in `member-owner-resolution.ts` + `owner-channel.ts` mirror + `verify-resolution-fixes.mts` control arms (48/48) |
| JAVA-W3-X-001 | P2 | xlang bridge | broker `JNI RegisterNatives` facts keyed by BARE Java method name vs `extractJavaFacts` keyed by mangled ABI name → the two shapes cannot pair | IN PROGRESS |
| JAVA-R2-X-015..019 | P3 | xlang bridge | duplicate http request sites; JAX-RS hosts set; protobuf `.java` convention; unused `allowedPairs` | PENDING |
| JAVA-R2-L-008 | P2 | xlang perf | bounded-path narrowing of xlang evidence reads (`touchedFileIds` through shared signatures) — only if entry points are stable after XL | PENDING |
| JAVA-R-B-015 | P2 | xlang discovery | endpoint/model discovery wiring — blocked on shared decision; re-check under 0.3.0 | PENDING |
| A-016 leftovers | P3 | fixtures | `this::`/`super::`, `synchronized`, `finally`, `yield`, text blocks fixtures | PENDING |

## Verification gates for this wave

```
bun run script/m14/run-fixtures.ts --lang java
npx tsc --noEmit -p tsconfig.json
npx tsx script/xl/verify-bridge-contract.mts
npx tsx script/xl/verify-bridge-langs.mts
npx tsx script/xl/verify-bridge-broker.mts
npx tsx script/xl/verify-graph-bridges.mts
npx tsx script/xl/verify-bridge-schema.mts
npx tsx validation/cross-language-fixtures/routes/verify.mts
npx tsx script/xl/verify-resolution-fixes.mts
npx tsx script/xl/verify-xl-fixes.mts
npx tsx script/java-lane/guard-import-precedence.ts
npx tsx script/java-lane/guard-static-receiver.ts
npx tsx script/java-lane/guard-c5-cross-file-receiver.ts
npx tsx script/tools/verify-regex-policy.ts
```

## C-005 adjudication — keep the withdrawal (proof)

`outputStream.toByteArray()` (clojure `ClassReader.java:331`, receiver `ByteArrayOutputStream` — a
JDK type) is one of the 10,667 rows the name model calls `resolved` after the owner channel declines
`ownerAbsent` (decls=1). The only declaration named `toByteArray` in the repo is
`ClassWriter.java:489` — binding the row there would be a WRONG edge. The owner channel's withdrawal
is exactly what prevents that. Same for `list.add(x)` -> `PersistentList.add` /
`ASeq.add` / `APersistentVector.add` (26 `add` declarations across clojure).

So option (b) ("keep the name binding when the owner names no project class") is REJECTED: it
would turn 10,667 honest NULLs into wrong bindings. The only honest route for these rows is an
external-receiver claim (like TS's `externalReceiver` + `importedBinding` on `computed(…)`), which is
a new claim kind and out of this wave's scope.

## Fix log

_Empty — wave just opened._
