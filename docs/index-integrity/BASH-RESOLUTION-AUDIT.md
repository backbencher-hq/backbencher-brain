# Bash lane — is "resolved" the right symbol, and can `source` reachability decide it

Two questions, both measured on external corpora in isolated stores. This is the durable record;
the tools are `src/ast/bash-resolution-verify.ts` and `src/ast/bash-command-substitution-refusal.ts`.

**Corpora.** consul (287 shell files) and nomad (77), extracted under `.tmp-bash-lane/` from
`.corpus/`. Indexed with `BB_DATA_DIR` pointing at a workspace-local store; the main store was
never written. Rebuilt with the current binary (`--force` then `--post`) before measuring, because
the earlier stores predated 8+ landed fixes.

---

## 1. Verification: does a resolved row name the symbol the line actually names

Until this pass, "resolved" meant only `target_symbol_id IS NOT NULL`. Nothing re-read the source.

Bash needs its own verifier because a command is a **bare word**: `run_it` at line start is a call,
`x=run_it` an assignment, `echo run_it` an argument. A substring test is therefore worthless, and it
was measured to be exactly worthless — "name appears on the line" returns **4,304 of 4,304 (100%)**,
the signature of a test that cannot fail. The checker asks a positional question instead: is the name
in command position (line start, or after `; & | ( { ! ?` backtick `$(` `then do else elif if while
until`, or a case arm's `)`).

| corpora | resolved | verified OK | WRONG | unverifiable |
|---|---|---|---|---|
| consul | 4,304 | 3,309 (76.9%) | 11 | 984 |
| nomad | 948 | 916 (96.6%) | 6 | 26 |

Per type, consul: `uses` 1729/1717/3/9 · `contains` 1022/1022/0/0 · `calls` 1498/518/8/972 ·
`exports` 29/26/0/3 · `part_of` 22/22/0/0 · `references` 4/4/0/0.

Unverifiable carries a named reason, never a silent OK: `cross-file-call-needs-source-chain` 970,
`arithmetic-or-test-context` 9, `trap-handler-command-string` 2, `line-is-not-an-export-statement` 3.

**Receipt discipline.** Every run prints table total, both NULL counts, resolved-in-table,
resolved-surviving-join and JOIN ROW LOSS. Measured join loss: **0 of 4,304**. This matters because
`source_symbol_id` is NULL for a large share of rows in a general store and a silent join there
measures a minority.

### The WRONG population — one defect class

All 17 rows are a **POSIX binary bound to a shell variable of the same name**:

- `CONSUL_RELEASE_DATE="…$(date +%Y)"` → `date` (variable) in an unrelated release script — 5 rows
- `hostname=$(hostname)` → `hostname` (variable), `ip=$(ip route get 1)` → `ip` — 4 rows
- `$(id -u)` → `id` (variable) in a JIRA script — 3 rows

A second shape (a `uses` binding a FUNCTION while a same-file `local` of that name exists but was
never published — `ui_version`, `ui_logo_type`) is a **publication** bug, not a binding bug, and is
out of scope for this lane.

### Falsification

1. Neutralizing every WRONG verdict fails 6 self-test arms and reports 0 WRONG on the corpus.
2. Seeding 3 known-wrong rows into a store copy moves WRONG 11 → 14, exactly +3.
3. **The corpus cross-check caught the checker itself**: 17 of an early 20 `uses` WRONG were bare
   names inside `(( ))`/`[[ ]]`; the trap-handler and backtick rows were bound *correctly*. Each is
   now a self-test NEGATIVE control, so the WRONG column cannot grow by misreading a valid construct.

Also fixed while measuring: `isAssignmentTo` and `isSourceLine` anchored on `^` and so missed every
indented body line (202 and 12 rows). After: `contains`/`part_of`/`references` verify 100%.

---

## 2. The command-substitution refusal

**Invariant.** `$(cmd)` or a backtick invokes a COMMAND, never a variable. `$(x)` runs the command
`x` off PATH; it does not expand the variable `x` (that needs `$x`). So a `calls` row whose reference
site is inside a command substitution and whose target symbol is a `variable`/`constant` is provably
wrong. Decidable from the source line plus the target's symbol type — no receiver typing, no PATH, no
vocabulary.

Shipped as `applyBashCommandSubstitutionRefusal(rawDb, projectId, { apply?, corpusRoot? })`, the
fleet's refusal signature. `deriveProjectRoot` recovers the corpus root from `brain_file`
(`path` is absolute, `relative_path` project-relative, root = the prefix) so the signature needs no
second source of truth. If the root cannot be derived the rule withdraws **nothing** rather than
guessing. Every query filters on `project_id`.

| corpora | calls WRONG before | after | withdrawn |
|---|---|---|---|
| consul | 8 | **0** | 8 |
| nomad | 6 | **0** | 6 |

Consul total WRONG 11 → 3 (the residue is the out-of-scope publication bug); nomad 6 → 0, and all 94
remaining calls verify. After `--apply`, **0** calls remain bound to a variable and **1,490**
function-bound calls are untouched.

It never re-binds. A withdrawn row becomes unresolved with `bindingPolicy =
calls-in-command-substitution-to-variable`. The honest statement is "this name is not the project's
variable", not "it is some other project symbol": for `$(date …)` the true referent is /usr/bin/date,
which this lane deliberately does not claim (BD12 forbids an external claim on an unqualified command
word, and that refusal stands).

Falsified both directions, 12 self-test arms. The negative half is load-bearing: a variable read
outside a substitution is never refused; a substitution earlier on the line does not swallow a later
read; an escaped paren does not open one; an unbalanced line fails **closed**. Two real bugs were
caught by those arms — `hostname=$(hostname)` needs the *second* occurrence, and the first version
failed **open** on `echo $(date`, which would have refused a binding on a parse accident.

---

## 3. The `source` reachability prize, decomposed

The 970 cross-file `calls` were "unverifiable" because a bash call reaches another file only through
`source`/`.`, and that reachability was never modelled. It is modelled now. The answer is that the
emission already exists — but it is **under-resolved in one specific direction**, and that direction
carries almost all the prize.

**What the analyzer already emits.** A `source`/`.` line produces a real file→file edge today:
`part_of`, target = the sourced file's `module` symbol, plus a `brain_import` row. Measured: the
corpus contains **23** source directives; the store holds **22** `part_of` rows. Emission is
therefore near-complete for the *directive*.

**What makes a call decidable.** A `source` graph reachability model, with three rules each forced
by a measurement that failed without it:

1. **LITERAL** — `source helpers.bash`.
2. **AGGREGATOR** — `build-support/scripts/functions.sh` sources an entire *directory*
   (`func_sources=$(find ${FUNC_DIR} …)`, then `source $src` in a loop), so every file under that
   directory is reachable from anything sourcing that one file. The store emits **zero** `part_of`
   rows for this file.
3. **CO-SCOPE** — a file sourced *by* X runs inside X's shell, so it inherits everything X loaded.
   `capture.sh` sources nothing and calls `snapshot_envoy_admin`; it is correct because
   `run-tests.sh` sources both `helpers.bash` and `capture.sh` into one shell. Treating a caller as
   an isolated unit is what made these look like name coincidences.

**The decomposition (base population 978 cross-file resolved calls):**

| emission added | reachable | share |
|---|---|---|
| **A.** store's own `part_of` edges | 32 | 3.3% |
| **B.** + aggregator emits one `part_of` per sourced file (4 more) | 179 | 18.3% |
| **C.** + wildcard `source ${CASE_DIR}/capture.sh` resolves to all matching candidates | **851** | **87.0%** |

The residual is 127 rows (13.0%) with genuinely no source path — e.g.
`.release/release-scripts/prepare-release-branch.sh` calling into `build-support/scripts/build-date.sh`,
two unrelated scripts that share no shell.

### The emission this lane needs

Only **two** shapes are missing, and both are the same defect: a `source` operand that is not a
literal path is dropped instead of being **expanded to its candidate set**.

1. **Wildcard / variable-directory operand.** `source ${CASE_DIR}/capture.sh` — the filename is
   literal (`capture.sh`), only the directory is a variable. The store emits a `part_of` row for
   exactly **10** such files while **62** exist. Required: when the basename of the operand is
   literal, emit one `part_of` edge per file in the project with that basename (78 `case-*`
   directories exist; the `part_of` targets should reflect the candidates, not one arbitrary pick).
   This alone is worth **+672 rows (3.3% → 87.0% of the class)**.
2. **Aggregator host.** `for src in $func_sources; do source $src; done` where `func_sources` came
   from a `find <dir>` — emit one `part_of` edge per file found. Worth **+147 rows** on its own, and
   it is a prerequisite for the build-support trees to resolve at all.

If only one is built, build (1): it is 4.5× the size and the operand shape is unambiguous.

### Why this is NOT wired as a "verified" stamp

Reachability proves the target **file** is in scope. It does not prove the **name** resolves to that
symbol, because a sourced library can define the same name, and bash would resolve it at run time by
definition order. It converts "cannot tell" from "the store records nothing" into "the store records
the file, and the name still needs a scoping decision". Blessing the 851 to make the table read
better would be exactly the over-claim this lane exists to prevent — the same reflex that refused the
904 external command words when 0 of them were refutable.

The refusal in §2 is what needs no reachability at all, and it is what removes every WRONG row.
