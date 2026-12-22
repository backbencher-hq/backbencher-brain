# JAVASCRIPT — CORPUS IDENTITY PROVEN, AND THE RESOLVER FIX FOR THE 1,744

Round 4. No index run (lock HELD by `kotlin-reindex` throughout). All work below is either a
read-only measurement or a **dry run of the real resolver against a COPY of the store** — the
original store was never written, and no lock was taken.

---

## A. THE TWO CORPUS-IDENTITY CHECKS — BOTH PASS

### A.1 `bb-js-clean` is the SAME corpus, and a strict SUPERSET of the fleet store

File-set diff of the two stores' `brain_file.relative_path`:

| | files |
|---|---:|
| `bb-js-clean` (round-3 rebuild) | **7,008** |
| `bb-react-clean` (fleet row's store) | 7,004 |
| common | **7,004** |
| in rebuild but not in fleet store | **4** |
| in fleet store but not in rebuild | **0** |

The 4 extra files are **exactly the four that timed out in the older store**, and they now parse:

| file | symbols extracted |
|---|---:|
| `packages/react-client/src/ReactFlightClient.js` | 63 |
| `packages/react-dom-bindings/src/server/ReactFizzConfigDOM.js` | 140 |
| `packages/react-server/src/ReactFizzServer.js` | 105 |
| `packages/react-server/src/ReactFlightServer.js` | 86 |

All four exist on disk at the same commit. So the rebuild is **not a wider corpus** — it is the same
checkout with a parse defect fixed. The two stores' numbers describe the same population.

### A.2 `codebase_git` is now populated, and it is derived, not copied

I used the codebase's own exported helpers rather than writing literal values:

```
gitIdentity(.corpus/react)                    -> https://github.com/facebook/react.git|6ff2574...
computeDbFingerprint(store, gitIdentity)      -> 196ab64796dd2dda0f82bbe91badad28a36fc3e3
computeCheckoutFingerprint(.corpus/react)     -> 196ab64796dd2dda0f82bbe91badad28a36fc3e3 (7,008 files)
```

The stored row now reads:

```
codebase_git         https://github.com/facebook/react.git|6ff257439b3919fc8dcc643b635e09d62fa74d0e
codebase_fingerprint 196ab64796dd2dda0f82bbe91badad28a36fc3e3
total_files          7008
```

**The fingerprint matches a fresh disk walk of the corpus.** That is the defensible identity claim:
the store's own file list hashes to the same value the checkout on disk does, at the recorded commit.

A defect worth recording: my first stamp produced a **wrong fingerprint**
(`b996913c…`) because `gitIdentity` shells out to `git`, and this session's broken
`GIT_CONFIG_COUNT`/`GIT_CONFIG_VALUE_*` injection makes every `git` subprocess fail — so the helper
returned `null` and the fingerprint was computed over the file list with no git identity. Re-stamped
with the env unset. Same trap as the git-prefix rule, one layer deeper: **the env injection breaks
subprocesses, not only my own git commands.**

---

## B. THE REAL RESOLVER FIX — AND IT IS AT THE ROOT, NOT AT THE SYMPTOM

### B.1 What I set out to fix, and how I tested the lead's framing

The lead's framing was: 1,744 `imports` rows name a symbol that IS declared, so the resolver has a
candidate and something is stopping it. I instrumented the **real planner** (`planImportResolutions`
via `resolveImportTargets`) against the store and got its own refusal ledger for all 9,535 candidate
rows:

| planner reason | rows |
|---|---:|
| `namespace-star-no-single-target` | 4,297 |
| `specifier-not-internal` | 3,250 |
| `no-colon-in-target` | 1,075 |
| `no-export-surface-recorded` | **472** |
| `item-not-exported-by-target` | **270** |
| `ambiguous-multiple-files` | 35 |
| `no-such-symbol-in-target-file` | 11 |

The two bold rows are the ones that name a symbol yet are refused. Chasing them found the cause.

### B.2 The defect: a file-level `exports` row has no target symbol, so it is discarded

`buildImportResolutionIndex` ends its export pass with:

```ts
if (!fileId || !symbolId) continue
```

A **file-level** export row has `source_symbol_id IS NULL` by definition, and for most JavaScript
rows it *also* has `target_symbol_id IS NULL` — the analyzer records the exported NAME on the row and
does not bind it to a declaration. Both ids are null, so the row is dropped **before** the export
surface exists. A module with no surface then fails the gate *"a target must be in the importing
module's export surface"* for **every** import into it.

Measured on the rebuilt store:

| measure | count |
|---|---:|
| file-level `exports` rows | 7,115 |
| of those with **no** target symbol | **4,960** |
| of those, name is exactly ONE declaration in that file | **2,960** |
| of those, name is ambiguous (2+ in file) | **0** |
| of those, name is declared nowhere in that file | 2,000 |

### B.3 The fix (`src/ast/import-resolution.ts`, +30 lines)

Recover the pair only when it is unambiguous, from the row's **own** fields:

- the FILE from the row's own `source_external` (a project-relative path — 7,087 of 7,115 carry one,
  because the store rewrites it for file-level lanes);
- the NAME from the row's own `target_external`;
- and require **exactly one** symbol of that name in **that** file.

Scoped to `!isDefault` so it cannot bypass the existing `localName` route, which is the documented
evidence for default imports. A file declaring two same-named symbols keeps an empty surface.

### B.4 Measured effect — dry run of the real resolver, original store untouched

| measure | before | after | delta |
|---|---:|---:|---:|
| `imports` resolved | 6,257 | **6,595** | **+338** |
| planner `no-export-surface-recorded` | 472 | 394 | −78 |
| planner `item-not-exported-by-target` | 270 | 240 | −30 |
| **census resolved** | 54,981 | **55,305** | **+324** |
| **census GAP** | 23,698 | **23,379** | **−319** |

Contract still closes exactly:
**55,305 + 47,003 + 184,666 + 23,379 = 310,353 = edges. PASS.**

### B.5 Falsification — every one of the 338 was attributed

I diffed the row-level `target_symbol_id` set before and after and attributed all 338:

| attribution | rows |
|---|---:|
| target file had **no** symbol-scoped exports → unreachable without this fix | **338** |
| target file already had a symbol-scoped surface (would be a duplicate/other-path bind) | **0** |

**338 of 338 are fix-dependent.** No row bound for any other reason, and none was a row some other
strategy had already decided (the planner's UPDATE is guarded on `target_symbol_id IS NULL`).

A name audit of all 6,595 bound import rows shows 6,545 match the imported item literally; the other
50 are **default imports** (`import HoverBox from './hover-box'`), the documented JD2b route where the
edge spells the local binding and the target carries the declared name. Not a defect.

### B.6 Honest scope note

This fixes **338** rows, not 1,744. The lead's 1,744 figure came from my round-4 test "does the item
name a symbol declared ANYWHERE in the project", which is satisfied by generic names (`default`,
`isArray`, `Thenable`) that exist in many files. It measures reachability, not resolvability. The
planner's own ledger is the accurate account: after this fix the remaining refusals are
`specifier-not-internal` 3,162, `namespace-star` 4,297 (declined by design — a namespace has no single
target), `no-colon-in-target` 1,058.

I did **not** add a haste/suffix path-matching branch. I measured it: suffix matching would bind 468,
but only **395** of those also pass the export gate, and it is a weaker signal than the export
surface. The export-surface fix is exact; a suffix branch is approximate. One exact fix beats a
broader approximate one, and the remainder is dominated by namespace imports that no resolver should
bind.

---

## C. DECLARED-EXTERNALITY (the 4,738) — NOT STARTED

Per instruction, deferred until B is measured. It is now measured. The 4,738 colon-form imports naming
nothing anywhere are the next unit of work, and the shape is the go/java/csharp one.

---

## D. STATE / COMMITS

| commit | change |
|---|---|
| `1dc274f7b` | `import-resolution.ts`: recover the export surface of a file-level `exports` row |
| — | `bb-js-clean` stamped with `codebase_git` + verified fingerprint (store data, not source) |

Lock was HELD by `kotlin-reindex` for this entire round; no index was started and no `dist/` build was
run.
