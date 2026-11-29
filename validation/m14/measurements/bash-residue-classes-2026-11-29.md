# bash — the residual of 47,123 edges, decoded into named classes

**POPULATION, FIRST.** `npx tsx script/m14/incoming-gate.ts bash sh,bash,zsh 0 --dump`, full ARM
population at HEAD `e81e7f307`: **3,367 admitted `.sh`/`.bash`/`.zsh` files in 118 repositories,
0 parse failures, 0 degraded**, **150,981 edges**.
Verdict: `resolved 102,711 · ambiguous 11,487 · unresolved 35,636 · extOK 1,057 · ext? 90 ·
extFAIL 0` → residual **47,123** (clause 1 FAIL).

Artifacts: `bash-final-dump-2026-11-29.txt` (the gate's own row-level dump, `BB_DUMP_LIMIT=200000`,
**48,270 rows — not truncated**), `bash-final-incoming-gate.log`, `bash-final-residual-gate.log`.

**THE PARTITION IS ASSERTED, NOT ASSUMED.** `validation/m14/fixtures/bash/probe-bash-residue-classes.mts`
consumes that dump and partitions every row into exactly one class; it prints `EXACT` only when the
class counts sum to the dump's row count, and exits 1 otherwise. Measured: **48,270 = 48,270, EXACT.**
The key space is built per repo for the 118 repos the dump names, using the gate's own two index
rules (`name`, plus the `qualifiedName` alias counted as the SAME declaration — a probe that skipped
the alias misclassified 5,234 rows on the first run and that error is recorded here rather than
quietly fixed).

## The class table

`C` = closable by the analyzer · `P` = closable by production's project scope · `I` = irreducible
for a single-file analyzer. Counts are edges in the 48,270-row dump.

| # | class | count | verdict | why |
|---|---|---|---|---|
| 1 | `calls` bare identifier, declared **nowhere** in its project | **27,254** | **P** | external executables (`grep` 1,838 · `cat` 1,280 · `sed` 1,136 · `rm` 1,001 · `jq` 875 · `git` 812 · `ansible-playbook` 692 · `mkdir` 590 · `dirname` 460). A single-file analyzer cannot know the project key space; production can, and a claim on them would verify (§B4). |
| 2 | `uses` bare identifier, declared **nowhere** in its project | **7,935** | **I** | environment / shell-supplied (`GTK_DEBUG_LAUNCHER`, `PREFIX`, `srcdir`). No corpus fact can decide it; the lane already marks the `SHELL_DEFINED_VARS` subset. |
| 3 | `uses` **same-file-declared AND collides** | **4,757** | **C** | **A real analyzer defect.** The target is respelled `<owner>.<name>`, and `owner` falls back to the script BASENAME — so two files named `git_push.sh` (or `cc.sh`, `ld.sh`, `runme.sh`) in one repo produce one key. `bashFileScopeOf()` (repo-relative scope, `:1111`) is computed and then **never used**; the spelling at `:1158` uses `scriptName`. 765 distinct dotted targets. |
| 4 | `calls` declared elsewhere, **collides** | **3,169** | **P** | a bare command declared 2+ times in the project. Production's own-file tie-break settles the edges whose own file declares it. |
| 5 | `uses` declared elsewhere, **collides** | **2,949** | **P** | same shape, reads. |
| 6 | `calls` **relative path** (`./build.sh`, `hack/x.sh`) | **695** | **P** | the file is usually the project's own; only the gate's admitted-file list can say. This is the class BD12-RELATIVE already withdrew claims from (102 refutations). |
| 7 | `references` path, **variable-rooted** (`$bundle_res/x.sh`) | **356** | **I** | a path is not a symbol; the gate's key space cannot answer one by construction. |
| 8 | `exports` **same-file-declared AND collides** | **269** | **C** | same basename-collision defect as class 3. |
| 9 | `calls` **same-file-declared AND collides** | **200** | **C** | same defect. |
| 10 | `calls` **script basename**, not a symbol (`w32_path.sh`) | 131 | **C** | a dot-bearing command word naming a sibling script by name; the analyzer withholds and the gate cannot answer it. Small; priced, not fixed. |
| 11 | `part_of` declared elsewhere, collides | 105 | **P** | `source` part names shared across two files with one basename. |
| 12 | `calls` **absolute path** (`/bin/expr`) | 90 | **I** | genuinely outside the project; already the BD12 claim's own class. |
| 13 | `references` relative path | 77 | **P** | path-shaped mention rows. |
| 14 | `calls` **namespaced bash function** (`kube::log::status`) | 72 | **C** | the gate's `pathLikeTarget` reads `:` as a path separator, so a namespaced bash function can never resolve — while this analyzer publishes `kube::log::status` as a symbol (`resolvedWithinFile: true`). A gate-side spelling question, reported not worked around. |
| 15 | `references` computed / non-name | 53 | **I** | no name to resolve. |
| 16 | `part_of` bare identifier nowhere | 47 | **P** | part name not in the project. |
| 17 | `part_of` script basename, not a symbol | 38 | **C** | spellings whose part is not a module symbol. |
| 18 | `references` declared elsewhere, collides | 30 | **P** | collision, reads. |
| 19 | `references` absolute path | 26 | **I** | outside the project. |
| 20 | `references` script basename, not a symbol | 8 | **C** | small. |
| 21 | `part_of` same-file-declared, collides | 6 | **C** | small. |
| 22 | `overrides` same-file-declared, collides | 2 | **C** | small. |
| 23 | `exports` bare identifier nowhere | 1 | **P** | singular. |
| | **TOTAL** | **48,270** | | equals the dump exactly |

Rolled up by who can close it:

| verdict | edges | note |
|---|---|---|
| **C — the analyzer can close it** | **5,366** | dominated by the basename-collision defect (class 3+8+9+21+22 = 5,234) |
| **P — production's project scope can close it** | **34,359** | dominated by class 1 (27,254) — a verified claim, not a fix |
| **I — irreducible for a single-file analyzer** | **8,545** | environment/shell variables, absolute paths, computed names, path-shaped mentions |

`11.1% C · 71.2% P · 17.7% I` of the non-resolved set. The lane's biggest single lever is **not**
externality: it is **class 3, the basename-collision defect (5,234 edges), which the analyzer itself
owns and can close** — `bashFileScopeOf` already exists and is unused.

## What each class needs next

- **Class 3** (5,234): use the repo-relative `fileScope` as the respelling owner instead of
  `scriptName`, so `<repo/path_to_git_push.sh>.git_host` is unique inside a project. This is a
  candidate fix for the next turn, and its acceptance test is *this probe re-run: class 3 → 0 with
  classes 1/2 unchanged*.
- **Class 1** (27,254): the bare-identifier external claim. A/B measured this round at 120 files —
  a blanket claim refutes **12** edges (all one name, `w32_path.sh`, a dot-bearing script basename),
  and a claim withheld for dot- and `:`-bearing names refutes **0**. That measurement and its
  decision belong to B4, not to this artifact, and it is recorded here only so the two items cannot
  contradict each other.
- **Class 14** (72): a gate-side `:`/path-shape question — reported to the lead, never worked around
  in the analyzer.
