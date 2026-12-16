# GO — SAME-PACKAGE REBIND DEFECT (`applyGoSamePackageRebind`)

**Status:** sound fix + undo path + falsifier LANDED and Lead-verified on copies; **production
re-post EXECUTED on the live store 2026-12-15 ~21:45 EST and the wrong rate RE-MEASURED after it**. 
**Measured:** 2026-12-15 on the nominal store
`.tmp-go-whole/data/projects/a34162e6b12cabecb3e7286e0bce59652cbf1331/brain.db` (read-only for
measurement; the store was NOT written by this work). Falsifiers ran on COPIES.
**Store shape measured:** 405,994 `brain_relationship` rows; 15,271 rows carry
`metadata.bindingBasis='go-same-package-scope'` = 15,210 bound + 61 refused (bound then withdrawn
by later passes: 60 `refused-production-to-test-declaration` + 1 `refused-no-callable-candidate`).
All counts below are over the **15,210 bound** rows unless stated.

---

## 1. What the defect is

`applyGoSamePackageRebind` (`src/ast/go-same-package-rebind.ts`, commit `6633f315f`, called from
`src/ast/parallel-indexer.ts:13853` after the Go width guards and the r1 gauge) repairs unbound rows
left by the Go guards. Its intended rule is right: a Go package is one directory, a declaration in a
sibling file is reachable with no import. Its implementation is not.

The candidate map was built with:

```sql
SELECT s.id, s.file_id, s.name FROM brain_symbol s JOIN brain_file f ...
WHERE s.project_id = ? AND COALESCE(f.language,'') = 'go'
```

- **no kind filter** — methods and struct fields (`property`) are candidates, and in Go a
  method/field is never package scope;
- **no qualifier check** — the recorded source expression is ignored, so a dotted `pkg.Leaf` row is
  treated as a bare name;
- **no package-clause check** — a directory may hold `package x` and `package x_test` (or external
  tests in `package x_test`), and they are separate scopes; the pass ignores the module pseudo-symbol
  that records each file's clause;
- **no test boundary** — production files can bind to `_test.go` declarations;
- **no nesting check** — a symbol nested in a function body (local type/var) is not package scope.

It then bound `target_symbol_id` to the single same-directory declaration whose **name** equals
`target_external`, ignoring all of the above. `is_cross_file` was hard-coded to 0, so the whole
second batch (`reboundAt=1797341928137`, 2,838 rows) claimed same-file. Measured bound rows with
`is_cross_file=0` among the basis: **2,838** (the first batch of 12,372 has cf=1).

Two batches wrote the rebinds (UTC): `2026-12-15T09:24:27Z` (12,433 rows) and
`2026-12-15T13:38:48Z` (2,838 rows); 12,433+2,838 = 15,271, of which 15,210 remain bound.

---

## 2. THE MEASURED WRONG CLASSES (15,210 bound rows)

The repaired classifier (`script/m14/go-rebind-wrong-rows-repair.ts`, dry-run) reproduces the
Lead's union and adds the selector→package-scope class:

| reason code | rows | what it is |
|---|---:|---|
| `go-selector-member-has-no-receiver-evidence` | **5,240** | dotted selector (`x.Field`/`x.Method`) whose target is a `property`/`method`, with no `receiverType` evidence — bound by spelling alone |
| `go-qualified-name-not-imported-package` | **2,673** | dotted `qualifiedType` whose qualifier is not an imported package naming the target's directory |
| `go-selector-names-package-scope-from-a-value-receiver` | **342** | dotted selector whose target is package-scope but the base is a local/receiver value, not a package qualifier |
| `go-member-target-not-package-scope` | **219** | bare row whose target is a `property` or `method` |
| `go-production-source-cannot-name-a-test-declaration` | **21** | production source (`is_test_file=0`) bound to a `_test.go` declaration |
| **TOTAL PROVABLY WRONG** | **8,495** | **55.9% of the 15,210 rebinds** |
| admissible exceptions (kept) | 23 | 22 dotted `X_test` self-imports in `client/servers/manager_test.go` (`servers.Manager`/`servers.Server` → `client/servers/manager.go`) + 1 dot-import in `client/state/upgrade_int_test.go` (`StateDB`) |
| sound (kept) | 6,692 | bare/package-scope, same clause, not prod→test, not nested |

Target-kind distribution of the bound rows: struct 5,506 · property 5,488 · function 2,000 ·
method 1,641 · constant 328 · interface 120 · type 85 · variable 42. Owner non-null targets 5,497;
**203** targets nested inside a function/method body (not package scope).

**Source-verified examples** (one per cause; from the dry-run sample):

```
dotted qualifiedType      api/error_unexpected_response_test.go  http.ResponseWriter -> ResponseWriter(property) @api/error_unexpected_response_test.go
selector->member          api/search_test.go  contexts.All        -> All(property) @api/deployments.go
selector->package-scope   client/allocrunner/taskrunner/envoy_version_hook.go  request.Task.Config -> Config(struct) @client/allocrunner/taskrunner/task_runner.go
bare->member              client/fingerprint/network_test.go  Name -> Name(property) @client/fingerprint/env_azure.go
prod->test                client/allocrunner/taskrunner/envoy_bootstrap_hook.go  structs.Node -> Node(property) @client/allocrunner/taskrunner/envoy_bootstrap_hook_test.go
```

The Lead verified the selector class at source earlier: `command/job_start.go:193-197`
(`sub *api.JobSubmission`, `sub.Format` → func `Format` @ `command/data_format.go`),
`nomad/acl_endpoint.go:1926+` (`authMethod.Config` → struct `Config` @ `nomad/config.go`),
`client/alloc_watcher_e2e_test.go:51/61` (`c *agent.Config`, `c.Client` → struct `Client` @
`client/client.go`) — all three are wrong binds (a selector on a local/receiver value is not a
package-scope reference).

**The earlier 8,138 union** (dotted 2,674 + method/property 7,129 + prod→test 21 minus overlaps)
omitted the 342 selector→package-scope rows and 17 prod→test dotted rows; the repaired classifier's
all-cause count is **8,495 of 15,210 = 55.9%** (sound 6,715 before carved exceptions — 6,692 after
the 23).

**Other-bases candidate class (separate):** 156 rows in *other* bases carry a dotted `qualifiedType`
naming a type and target a same-named method — 122 `structural-declared-both-ends` + 34
`r1-qualified-name` (e.g. `multierror.Error` → method `Error` @ `nomad/structs/structs.go`;
`hcl.EvalContext` → method `EvalContext` @ `jobspec2/types.config.go`; `jose.JSONWebKeySet` →
method; `set.Set` → method). They are provable wrong but are NOT in this defect's count; `tc.migrate`
→ local-type property may be legitimate, so the class needs its own per-row verification.

---

## 3. THE SOUND FIX (what the pass must require)

`src/ast/go-same-package-rebind.ts` rewritten (448 lines):

1. **Candidate kinds package-scope only:** `function`, `struct`, `constant`, `variable`, `type`,
   `interface` — never `property`, `method`, or the per-file `module` pseudo-symbol.
2. **Candidates carry no `owner_symbol_id`** and are **not nested inside a `function`/`method`
   body** (150 nested package-scope-kind symbols excluded).
3. **Keyed `(directory, package clause, name)`**, source must be in the same package clause.
4. **Bare name rebound only inside the caller's own clause**, with two exceptions proven by the
   source file's own import statement: `import . "…/pkg"` (dot import), and `foo_test` importing
   `…/pkg` by name `foo` (self-import) where a dotted `foo.Bar` may name `foo`'s declaration.
5. **No row with a dotted expression is rebound outside exception 4's self-import case.**
6. **Never production→test** (`is_test_file=0` → `is_test_file=1`).
7. **`is_cross_file` derived** from the two file ids (`target.file_id !== source.file_id ? 1 : 0`),
   not hard-coded.

**Result on a repaired copy:** scanned 66,238; **rebound 3,085** (bare 3,084, namedSelfImport 1,
dotImport 0); skippedQualified 61,359; ambiguous 8; noSamePackageCandidate 1,786;
prodToTest 0; pkgMismatch 0.

---

## 4. THE UNDO PATH (for the 8,495 rows already bound)

`script/m14/go-rebind-wrong-rows-repair.ts` — kept SEPARATE so the pass stays a pure binder. It
selects only provably-wrong bound rows by the five indicators above, and writes:

```
target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0,
metadata: bindingPolicy='withdrawn-go-same-package-rebind-wrong',
          reasonCode=<one of the five>, withdrawnFromBasis='go-same-package-scope',
          withdrawnTarget=<old target id>, withdrawnAt=<ms>
  and removes bindingBasis / reboundAt
```

`withdrawn-go-same-package-rebind-wrong` is a `withdrawn-` policy (the taxonomy's by-design family)
and is **not** in `GO_REPAIRABLE_POLICIES`, so the fixed pass will not re-pick it, and a census
counts it as a named decision rather than a gap. The undo also clears the hard-coded
`is_cross_file=0` on the rows it un-binds (the 2,838 second-batch rows are all inside the wrong set).

Usage:

```
npx tsx script/m14/go-rebind-wrong-rows-repair.ts                    # dry-run (read-only)
npx tsx script/m14/go-rebind-wrong-rows-repair.ts --apply [db]       # transactional + idempotent
```

**Lead verification on a fresh copy** (`.tmp-go-probe/undo-check.db`, sqlite `.backup` of the
quiescent store; deleted after; the polluted `.tmp-go-probe/rb-falsify.db` was NOT used):

```
DRY-RUN : bound 15,210 · wrong 8,495 · admissible 23 · sound 6,692
          reasons 5,240 + 2,673 + 342 + 219 + 21
--apply : APPLIED: 8,495 rows un-bound; after: bound=6,715 wrong=0 admissible=23 sound=6,692
          rows carrying 'withdrawn-go-same-package-rebind-wrong': 8,495
          IDEMPOTENT: re-classify wrong=0 → RESULT: PASS
then the FIXED pass on the same repaired copy:
          scanned 66,238 rebound 3,085 (bare 3,084, namedSelfImport 1)
          bound 153,121 → 156,206 ; withdrawn rows re-bound: 0
```

---

## 5. FALSIFIER — before/after

`script/m14/go-same-package-rebind-falsify.ts` plants every shape in a COPY; `--old` runs the same
plants against the v1 snapshot (`validation/go-lane/results/go-same-package-rebind-old.ts`).

```
BEFORE (--old): RESULT: FAIL — 25 assertion(s)   [neg_dotted, neg_sel_pkg, neg_sel_member,
                                                      neg_bare_member_prop/method, neg_nested_fn/method,
                                                      neg_prodtest, is_cross_file … got bound]
AFTER          : RESULT: PASS
```

Covered: `pos_bare`, `pos_samefile`, `pos_xtest` (named self-import), `pos_dotimp`; `neg_dotted`,
`neg_sel_pkg`, `neg_sel_member`, `neg_bare_member_prop`, `neg_bare_member_method`, `neg_nested_fn`,
`neg_nested_method`, `neg_prodtest`, `neg_pkgmismatch`, `neg_ambiguous`, `neg_nocand`; `is_cross_file`
1/0/1/1; `reboundNamedSelfImport=1`; `reboundDotImport=1`; `reboundBare=2`; idempotent second run.
Outputs: `validation/go-lane/results/go-same-package-rebind-falsify-{before,after}.txt`.

---

## 6. PRODUCTION RE-POST — the commands (EXECUTED 2026-12-15 21:45 EST; see §7 for the results)

On a quiet store (no `.index.lock`, WAL stable):

```sh
# 1. dry-run confirmation (read-only)
npx tsx script/m14/go-rebind-wrong-rows-repair.ts
# 2. un-bind the 8,495 wrong rows (transactional, idempotent)
npx tsx script/m14/go-rebind-wrong-rows-repair.ts --apply
# 3. if a post-processing run is wanted, it now uses the fixed pass (already wired via parallel-indexer.ts:13853);
#    re-run the go post-processing on the store (bb index --post <store>), which calls the fixed
#    applyGoSamePackageRebind and binds the newly-unique sound rows (expected ≈3,085 on this snapshot).
# 4. RE-MEASURE the go wrong rate on the repaired store (the recorded 1.005% predates the rebinds).
```

Expected post-repair state on the snapshot: 15,210 bound → 6,715 bound after undo (+ 3,085 sound
rebinds after the fixed pass = 9,800 bound of that basis), 8,495 withdrawn, GAP grows by the
un-bound rows until the fixed pass re-binds the sound ones. The re-post was executed and the rate re-measured — see §7 (917/101,069 = 0.91%). The recorded
756/75,256 = 1.005% (2026-12-10) is superseded.

---

## 7. THE PRODUCTION RE-POST — EXECUTED 2026-12-15 ~21:45 EST

Store: `.tmp-go-whole/data/projects/a34162e6b12cabecb3e7286e0bce59652cbf1331/brain.db`
(quiescent: no `.index.lock`, WAL 0, `quick_check` ok, 405,994 rows; backup taken first at
`.tmp-go-probe/pre-repost-backup.db`).

```
1. npx tsx script/m14/go-rebind-wrong-rows-repair.ts --apply
   APPLIED 8,495 rows un-bound; bound 15,210 -> 6,715 (wrong 0, admissible 23, sound 6,692); idempotent
2. fixed applyGoSamePackageRebind (in a transaction, .audit132.mts):
   scanned 66,238 · rebound 3,085 (bare 3,084, namedSelfImport 1, dotImport 0)
   reserved: skippedQualified 61,359 · ambiguous 8 · noSamePackageCandidate 1,786
   withdrawn rows re-bound: 0 · basis-bound rows now: 9,800
```

**Store after the re-post** (Go-source scoped, contract closes):

| bucket | before | after |
|---|---:|---:|
| go edges | 312,849 | 312,849 |
| go resolved | 127,528 | **122,118** |
| by_design | 165,319 | 170,729 |
| external | 12,634 | 12,634 |
| GAP | 7,368 | 7,368 |
| sum | 312,849 | 312,849 |

(by_design +8,495 withdrawn − 3,085 re-bound = +5,410; resolved −8,495 + 3,085 = −5,410; the
contract is 312,849 = 122,118 + 170,729 + 12,634 + 7,368 ✓.)

**WRONG RATE RE-MEASURED on the repaired store** (same instrument:
`validation/go-lane/verify-go-whole-population.py --db <live> --corpus .corpus/nomad`; the
pre-repost backup measured with the same instrument for a like-for-like comparison):

| | pre-repost (backup) | post-repost (live) |
|---|---:|---:|
| examined, Go-source rows | 127,528 | **122,118** |
| OK | 97,260 | **100,152** |
| WRONG | **4,087** | **917** |
| UNVERIFIABLE | 26,181 | 21,049 |
| decided | 101,347 | **101,069** |
| **wrong rate of decided** | **4.03%** | **0.91%** |
| unverifiable share | 20.53% | 17.24% |

The recorded **1.005%** (756/75,256, 2026-12-10) was on a pre-rebind population and is superseded by
**917/101,069 = 0.91%**. The 4,087 → 917 drop is exactly the rebind wrongs removed; remaining
WRONG by reason: uses `member-access-bound-to-package-level-symbol` 491, `qualified-wrong-package`
201, `qualified-by-external-import` 6; references 55 / 83 / 17 + `target-name-absent-from-line` 61;
instantiates 2 / 1. Remaining wrong is the old structural residue, not rebind rows: the repaired
basis has **0 provably wrong** rows (re-run of the undo classifier: `bound 9,800, wrong 0,
admissible 24, sound 9,776`). One remaining prod→test resolved row is
`plugins/shared/hclspec/hcl_spec.pb.go` → `.proto` (protobuf `is_test_file=1` — a test-classification
artefact, not a Go test file).

---

## 8. What this page does NOT claim

- The 917 remaining WRONG rows are mostly the old structural classes (member-access bound to a
  package-level symbol, qualified-wrong-package); they are NOT this defect's rows and were not
  repaired here.
- The 6,692→9,776 "sound" rows are sound by the stated rules, not individually source-verified.
- The 8,495 are the provable subset; the 6,692 "sound" rows are sound by the stated rules, not
  individually source-verified.
- The 156 other-bases dotted-type-to-method rows are a separate candidate class, not counted here.
- The wrong rate 1.005% is historical; no repaired-store wrong rate exists yet.
