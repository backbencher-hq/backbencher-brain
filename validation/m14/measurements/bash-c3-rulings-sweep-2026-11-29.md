# C3 — the 24 rulings re-read against HEAD, and the three defects the sweep found

The question asked of every ruling, and of every name-keyed guard the code contains:

> **Does a spelling, name, keyword or flag decide an edge's existence, or what an edge names, where a
> DECLARATION should have decided?**

Five defects in the fleet shared that shape. This lane produced **four of them**, and all four were
invisible to fixtures, mutants and the completeness inventory until the sweep looked.

## The sweep, ruling by ruling

| ruling | what it claims | what HEAD does | verdict |
| --- | --- | --- | --- |
| BD1 | line is mandatory, on the name-bearing node | every fixture pins a line per row; `dropBashEdgeLines` mutant caught | ok |
| BD2 | script is the module, basename WITH extension | `scriptNameOf` returns the basename w/ extension | ok |
| BD3 | `trap 'h' SIG` emits `calls` with `viaTrap` | emits; **but see BD22** — the handler guard had a second copy of the builtin test | **defect → BD22** |
| BD4 | computed command is not a call; the read is `uses` | `Dynamic Command Name` pattern, no edge; `dynamic-command-call-emitted` mutant caught | ok |
| BD5 | no call from a damaged region, scoped to the NAME | `isRecoveredCommandWord`, one gate for both command paths | ok |
| BD6 | `unset` emits nothing | verified by BA-G1's probe this round; 594 operands, 0 edges | ok |
| BD7 | seven types emitted | gate table: calls/uses/contains/references/exports/overrides/part_of; `imports` 0 by BD16 | ok |
| BD8 | case-arm suppression LIFTED | `case_item` only appears in a walk list, never as a suppression | ok |
| BD9 | source target is the path VERBATIM | `dequotePath` only; no rewriting | ok |
| BD10 | flags mutually exclusive; one pre-pass | `isFunctionCall = isLocal` / `isExternalCommand = !isLocal` are exact complements | ok |
| BD-gap-closure | arithmetic operands read | 4 mutants + fixtures exercise it | ok |
| BD-census-authority | analyzer does not classify itself | `bash-node-types-compare.ts` derives it | ok |
| BD-word-vs-identifier | `word` is a command only under `command_name` | single position check | ok |
| BD-shell-defined-vars | `isShellDefined` labels, does not suppress | `:2072` spreads metadata only; the edge is emitted regardless | ok |
| BD-perf | one iterative walk | no recursion in the walk | ok |
| BD-assigned-in-file | `isAssignedInFile` from any owner | post-walk pass | ok |
| BD8b | `overrides` emitted | 85 edges at HEAD; `overrides-edge-dropped` mutant caught | ok |
| BD11 | quoted `export "N=v"` emits | `staticNameOfDeclarationString`, `export-quoted-shape-bd11` | ok |
| BD12 | path-invoked claim, relative withheld | two branches (absolute, Windows drive) | ok |
| BD13–BD17 | the ambiguity column, adjudicated | re-pinned this round (`_population_moved`), B7 proves the column nesting | ok |
| BD19 | `-f` is not an export | fixed this round, fixture + mutant | **defect → fixed** |
| BD20 | a declaration outranks a builtin NAME | fixed this round, fixture + mutant | **defect → fixed** |
| BD21 | **combined export flags** | `-ax`/`-rx`/`-gx` emitted NOTHING; the scan matched the whole word | **defect → BD21** |
| BD22 | **trap path's own builtin guard** | `trap 'help' INT` dropped where the file declares `help()` | **defect → BD22** |

## The residual name-keyed guards, each checked and left

`grep` for every `.has(...)` guard that returns or continues, i.e. every place a NAME alone could
decide an edge:

| site | guard | why it is correct |
| --- | --- | --- |
| `:354` | `SHELL_RESERVED_WORDS.has(text)` | tested against bash: `if/then/else/fi/do/done/while/until/for/case/esac/in/function/coproc` are parse errors as function names, and `time` resolves to the KEYWORD even when a function of that name exists — so the reserved word genuinely wins |
| `:958`, `:1042`, `:1085` | `functionDeclLines` / `namesWithNonFunctionDecl` | these CONSULT the declaration sets rather than bypassing them |
| `:1498` | `SHELL_DEFINED_VARS` → `externalShellVariableEvidence` | returns no claim when the file DECLARES the name (`cands.length > 0` → `{}`) |
| `:2059` | `SPECIAL_VAR_PUNCTUATION` (`@ * ? $ # ! _`) | not declarable: `?=1` is `command not found` in bash |
| `:3031` | `SHELL_BUILTINS && !localFunctions` | BD20's fix |
| `:3309` | same, trap path | BD22's fix |

## What this sweep cost and what it earned

Four defects, four fixtures, four mutants. Three of the four (`BD19`, `BD21`, `BD22`) were in code no
existing fixture exercised, and `BD20` was found only after the question was asked of BD19's
neighbour. **The method is the finding**: a lane that has found one defect of a shape should sweep
every site of that shape, because two copies of one rule is a structural reason for the second to be
wrong.
