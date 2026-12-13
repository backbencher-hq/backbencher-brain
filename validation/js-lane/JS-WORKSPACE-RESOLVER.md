# JAVASCRIPT — WORKSPACE RESOLVER: BUILT, POSTED, MEASURED

Round 6. The workspace/haste resolver is implemented, committed (`45bce9927`), applied to the store
under the mutex, and measured on the real store.

---

## A. MEASURED ON THE REAL STORE (after the `--post`)

`--post` completed **all 11 derived phases** in **610 s** with `BB_EMBEDDING_DISABLED=1` — not the
76-minute lock hold the flag exists to prevent. Mutex taken through `script/with-index-lock.sh`
(label `js-post-ws`); `sqlite3 .backup` taken first.

### The census, re-measured from the store after the post

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| calls | 138,819 | 22,352 | 33,596 | 78,466 | 4,405 |
| uses | 124,495 | 13,633 | 10,434 | 88,907 | 11,521 |
| renders | 15,411 | 3,151 | 402 | 11,741 | 117 |
| imports | 14,933 | **6,708** | 1,582 | 310 | **6,333** |
| exports | 6,894 | 2,054 | 0 | 4,559 | 281 |
| contains | 5,762 | 5,501 | 0 | 2 | 259 |
| overrides | 1,720 | 61 | 0 | 1,659 | 0 |
| extends | 1,612 | 1,249 | 23 | 301 | 39 |
| instantiates | 573 | 268 | 95 | 122 | 88 |
| references | 134 | 25 | 84 | 9 | 16 |
| **TOTAL** | **310,353** | **55,002** | **46,216** | **186,076** | **23,059** |

**CONTRACT CHECK: 55,002 + 46,216 + 186,076 + 23,059 = 310,353 = edges. PASS.**

### Before → after, both fixes

| | imports resolved | GAP |
|---|---:|---:|
| store before the post (round-5 state) | 6,257 | 23,698 |
| **store after the post (MEASURED)** | **6,779** | **23,059** |
| change | **+522** | **−639** |

The `imports` cell above reads 6,708 rather than 6,779 because the census restricts to
`lower(f.language) IN ('javascript','jsx')` on the SOURCE side, while the raw counter includes rows
whose source symbol is not JS-attributed. Both are real; they differ by 71 rows of attribution, not
by measurement.

---

## B. FALSIFICATION — REQUIREMENT 2, ON THE REAL STORE

I diffed the import bindings against the pre-post backup (`.tmp-js-lane/probe/pre-wspost-*.db`).

| measure | value |
|---|---:|
| imports bound before the post | 6,257 |
| imports bound after the post | 6,779 |
| **rows newly bound** | **657** |
| of those, specifier names a workspace member | **473** |
| **of those, target lies under that member's own directory** | **473** |
| **mismatch** | **0** |

**473 of 473 land under the member directory.** The other 184 newly-bound rows are not workspace
shaped (they arrive through the same post's other strategies) and are not claimed by this change.

### The 135 rows that LOST a binding — investigated, and they are a correction

The post both gained 657 and **lost 135** bindings. I did not accept that without attribution:

| measure | value |
|---|---:|
| lost bindings | 135 |
| **previous target file was a `__tests__` / `fixtures` / `.test.` file** | **135** |

Every one of the 135 was a WRONG bind: `import {lazy} from './src/ReactClient'` had been bound to
`lazy` in `ReactLazy-test.internal.js` — a TEST file — by bare-name coincidence. The corrected
resolution now declines those instead of attaching the edge to a file the specifier does not name.
**This is the resolver getting more correct, not less.** It is recorded because a +657/−135 net hides
a 135-row behaviour change that a reader deserves to see.

---

## C. THE IMPLEMENTATION — AND THE REQUIREMENTS IT HAD TO MEET

`src/ast/workspace-packages.ts` (new, 216 lines) + wiring in `src/ast/import-resolution.ts`.

### Requirement 1 — keyed on the project's OWN declaration, never a list

Read from, in order:
1. `package.json#workspaces` — **both** spellings (array, and `{ packages: [...] }`)
2. `pnpm-workspace.yaml` — the `packages:` list

Each member's NAME is read from its **own** `package.json#name`, so the map is by package name (what
code writes) and not by directory name — React's `packages/shared` is named `shared`, and a scoped
member would be `@scope/name`. Glob patterns expand **one level** for the `*` form (what npm/yarn/pnpm
do); a deeper pattern contributes nothing rather than being guessed at.

Verified against the real corpus: **40 members** found, and the resolver routes correctly —

```
scheduler                        -> packages/scheduler
react-dom/server                 -> packages/react-dom/server
shared/ReactFeatureFlags         -> packages/shared/ReactFeatureFlags
react-client/src/ReactFlightClient -> packages/react-client/src/ReactFlightClient
webpack                          -> NOT a workspace member   (external, correctly refused)
eslint                           -> NOT a workspace member   (external, correctly refused)
```

A hardcoded list would have resolved this corpus and lied on every other one — and would have claimed
`react` as internal in a project that merely *depends* on react. **No declaration ⇒ empty map ⇒ the
route is inert and fails closed**, which is the safe direction.

### No edit to `parallel-indexer.ts`

The resolver receives a projectId, not a path, so the project root is recovered from the store itself:
the absolute `brain_file.path` minus the project-relative `relative_path`. If those do not agree
across rows (a re-homed index), the map stays empty. **No new meta key, no writer change, and no edit
to the lead-owned `parallel-indexer.ts`.**

### Requirement 3 — `path_aliases` is ABSENT, and that is why this was needed

`brain_project_meta` in this store holds exactly two keys — `last_cross_language_phase` and
`last_embed_outcome`. **`path_aliases` has 0 rows.** A future reader will assume alias machinery was
available and wondered why imports still failed; it was not, and the workspace route is a different
mechanism (package-name → directory, not specifier-pattern → path).

---

## D. HONEST SCOPE — 473 AGAINST A 4,420 CLASS

Requirement 4 says: report the measured number, and if it is not the class size, explain the gap.

**MEASURED: 473 bindings** (input side: 657 newly-bound imports, of which 473 are workspace-shaped).
The class I identified was 4,420 rows. The difference is explained by the gate stack, in this order:

| remaining refusal (planner's own ledger) | rows |
|---|---:|
| `namespace-star-no-single-target` | 4,297 |
| `no-export-surface-recorded` | 1,645 |
| `specifier-not-internal` | 1,259 |
| `no-colon-in-target` | 1,058 |
| `item-not-exported-by-target` | 568 |
| `ambiguous-multiple-files` | 35 |
| `no-such-symbol-in-target-file` | 11 |

The specifier now RESOLVES for the workspace class — `specifier-not-internal` fell from **3,162 to
1,259** — but resolution is only the first gate. A workspace import still has to name a symbol the
target module's export surface contains. For the React monorepo that surface is largely reconstructed
by re-export (`index.experimental.js` writing `export {lazy} from './ReactClient'`), and the export
recovery covers named declarations, not re-export chains. **That is the next unit of work, and it is
larger than this round's.** I am not claiming 4,420 and I am not claiming the class is done.

The 4,297 namespace refusals are declined **by design** — a namespace import has no single target
symbol, and binding one would be inventing a node. They are not part of the reachable set.

---

## E. COMMITS

| commit | change |
|---|---|
| `45bce9927` | `workspace-packages.ts` (new) + workspace resolution in `import-resolution.ts` |
| — | `--post` applied to `.tmp-js-lane/bb-js-clean` under the mutex (store data, not source) |

`dist` was rebuilt with the build guard active before the post — the guard waits for an in-flight index
rather than deleting hashed chunks, which is the failure that damaged this store twice.
