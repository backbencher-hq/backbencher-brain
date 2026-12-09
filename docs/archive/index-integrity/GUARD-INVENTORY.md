# Guard inventory — every verified refusal wired into the pipeline

All guards run in `runPostProcessing`, after cross-file resolution (they select on facts the
resolution pass WRITES) or at the top of `resolveRelationships` where they must decide FIRST.
Every one is proven by a log line and marker rows in a real `bb index` run, never by a direct call
(see Hazard 6). Every one is falsified in both directions by its lane.

| # | guard | lane | rows | measured on |
|---|---|---|---:|---|
| 1 | java static-import precedence | java | 5,530 | guava 807,197 |
| 2 | java override self-edge | java | 19,354 | guava |
| 3 | java cross-reactor | java | 91,640 | guava |
| 4 | java override declaring-type rebind | java | +45 | guava |
| 5 | c-family linkage (C static / C# private / field→callable) | c-family | 314 + 619 | redis 139,280 / newtonsoft 111,194 |
| 6 | multi-lang type refusals (instantiation-of-value, production→test) | small-langs | 20 + 694 | scalatra / ggplot2 |
| 7 | go qualified-external | go | 75 | consul, complete store |
| 8 | go wrong-package qualifier | go | 57 | consul |
| 9 | typescript i13 scoping | typescript | 376 | vscode-complete 1,215,428 |
| 10 | bash command-substitution | bash | 8 | consul 6,342 |
| 11 | r1 scoping | lead | 6,225 (scala) / 16,475 (moment) | live index |
| 12 | js same-file preference | javascript | 821 rebound | moment/express/lodash |
| 13 | import-target resolution, run FIRST | python | +681 | pygments+rich |

## Ordering, and why it is load-bearing

```
resolveRelationships:
  import-target resolution   FIRST — an import specifier names the file AND the binding,
                             so it outranks every ranking rule. Placed late, 730 rows
                             were already claimed and it saw 794 instead of 1,524.
  contains line-hint, own-file, r2, r3, r3c, r4, i13 name passes
runPostProcessing, after resolution:
  bash command-substitution
  go qualified-external → go wrong-package
  multi-lang type refusals
  java cross-reactor → java override rebind
  c-family linkage
  r1 scoping              → typescript i13 scoping → js same-file preference
```

`r1` before `js same-file` is deliberate: r1 only ever UNBINDS (it answers "this target is
wrong", never "here is the right one"), so the js pass must be able to see those withdrawals.
450 of moment's rebinds and 321 of express's came from rows r1 had withdrawn.

## What each guard rests on

Every rule is a **language fact about reachability**, not a heuristic:

- internal linkage — a file-scope C `static` is invisible to other translation units
- accessibility — a `private` C# member is reachable only inside its declaring TYPE
- constructibility — an instantiation cannot name a value
- dependency direction — production code cannot depend on a test declaration
- module closure — a TS module cannot name a declaration it cannot reach
- linkage by build — two Maven reactors are alternative builds of the same classes
- command semantics — `$(cmd)` invokes a command, never a variable
- identity — a bare type name that exists in several files is not an identity

## Deliberately NOT implemented

- **receiver typing** — `uses` has a 26% reachable ceiling; 68.9% of its unresolved rows name a
  leaf with multiple project declarations. Ruled out permanently, on arithmetic.
- **C++** — no corpus. All 8 `.cpp` files in the redis corpus are under `deps/`, which the
  indexer skips. Recorded as UNMEASURED, not as a pass.
- **kotlin, swift, dart, elixir, clojure, solidity** — no corpus, no lane, no store. Queued.
