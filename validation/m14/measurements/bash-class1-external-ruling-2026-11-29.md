# bash — CLASS 1 (27,254 `calls` edges naming a bare identifier their project does not declare): priced and DECLINED

**Population.** `incoming-gate.ts bash sh,bash,zsh 0 --dump` at HEAD, **3,367 admitted files /
118 repos / 150,981 edges**; class 1 = 27,254 rows of the 44,184 residual (62%).
Instruments: `probe-bash-class1-trade.mts`, `probe-bash-claim-refutability.mts`,
`probe-bash-class1-oracle.mts` (all committed beside this file).

## 1. The first measurement was a check that could not fail — recorded, not hidden

`probe-bash-class1-trade.mts` v1 scored the class-1 set, which is DEFINED as "the project declares
this name 0 times" — the same predicate `verifyExternalClaim` uses. It reported **27,254 verified /
0 refuted**, which is the rule agreeing with the definition that selected its own population. The
function was rewritten to score **every dumped `calls` row** (31,611). The corrected trade:

| rule | VERIFIED | REFUTED | uncheckable | DISPLACED a real answer | still non-resolved |
|---|---|---|---|---|---|
| R0 nothing claimed (today) | 0 | 0 | 0 | 0 | 31,611 |
| R1 every class-1 bare identifier | 27,368 | **2** | 872 | **0** | 3,369 |
| R2 shell-identifier spellings only | 25,750 | 0 | 0 | 0 | 3,092 |

`DISPLACED-a-real-answer = 0` on both rules: the claim never converts a resolved/ambiguous row into
an external one. That part is a genuine safety property, and it holds structurally — a generic marker
is read only inside `classifyEdge`'s `decls === 0` branch, and at `decls === 1` the row falls through
to `resolved` untouched.

## 2. But "0 refuted" is the classifier declining to look — the control proves it

`probe-bash-claim-refutability.mts` plants the two cases the claim's definition requires:

```
CONTROL A  target declared 3x, claim attached   -> ambDeclOnly   (claimOnAmbiguous: ownFileSilent)
CONTROL B  target absent, claim attached        -> externalVerified
EDGE CASE  target declared exactly 1x           -> resolved (claim not even recorded)
```

**A FALSE bash external claim is never `externalRefuted`.** On `decls > 0` the generic marker is not
consulted for the outcome at all; on `decls === 1` it is not even recorded. So `REFUTED = 2` over
27,254 edges is not a clean bill of health — it is the arbiter saying nothing. Per the programme's
rule, **a check that cannot fail is not evidence**, and this is why the trade above cannot be used as
the justification FOR the claim.

This is also why the historical shapes do not transfer. fsharp and powershell could settle their
questions because their claims are **checkable** (`strict-absent` namespace lists, manifest facts).
Bash's generic marker is not: `verifyExternalClaim` has exactly one refuting branch for a bare name —
`declCount.get(tgt) > 0` — which by construction only fires when the project DOES declare the name,
and that branch is unreachable from the `decls === 0` gate.

## 3. An independent oracle prices the class, and says the claim would be FALSE on a third of it

`bash -c 'type -t NAME'` — the shell's own resolver, independent of any key space — over the 30,826
bare-name `calls` edges (1,309 distinct names):

| `type -t` | names | edges | what it is |
|---|---|---|---|
| `file` | 278 | **17,668** | a program genuinely on PATH — external to any project |
| `nothing` | 1,031 | **13,158** | a program this machine lacks, **or a function a sourced library defines** |

The 13,158 are exactly the population the withdrawn wide marker was refuted on in 2026-10 (82 of 435
edges naming a `function_definition` the same repository declares; 62 of them `kube::test::*`).
A blanket claim would assert "external" on all of them, and the arbiter could not refute a single one
of those assertions. `kubectl` alone is **1,680** bare-name edges and is **not declared anywhere in
that project** — so it is not even a counterexample the corpus can supply; the claim would be true
there and false elsewhere with no way to tell the two apart.

## 4. RULING — DECLINED, with the number and the falsifier

**DECLINED: the wide bare-identifier external marker is NOT emitted.** BD12's path-invoked rule
(`isExternal` + `externalEvidence: "pathInvokedCommand"`, absolute/rooted paths only) stands unchanged.

- **Priced cost of the decline:** 27,254 edges stay in `unresolved`. That is the honest number, and
  it is the largest single line in the residual.
- **Why declining beats claiming:** a claim would move ~27,368 edges from `unresolved` to
  `externalVerified` while being **unfalsifiable** — it would raise the lane's headline number by
  roughly 18 percentage points of residual, and the number would mean nothing. That is
  laundered, not measured, and it is the failure mode this lane's BD12 withdrawal already chose
  against once.
- **What WOULD change the ruling (the falsifier, and it is runnable):** a *closed, corpus-independent*
  list of names bash guarantees are never project declarations — the mechanism fsharp used. Bash's
  only such list is `SHELL_BUILTINS` (+ keywords), which **this analyzer already refuses to emit
  `calls` for**, so the constructible claim is already at zero. The ruling flips if one of these is
  produced and measured:
  1. the arbiter gains a branch that **refutes** a generic marker on `decls > 0` (i.e. CONTROL A
     above starts reading `externalRefuted`), AND
  2. re-running `probe-bash-class1-trade.mts` then shows `REFUTED` below the fleet's tolerance over
     the full population.
  Run it with: `npx tsx validation/m14/fixtures/bash/probe-bash-claim-refutability.mts` (the
  control) and `... probe-bash-class1-trade.mts <dump>`.
- **Second, narrower consequence:** the 17,668 `file` edges are genuinely external and *would* be
  truthful claims. They cannot be separated from the 13,158 by anything single-file — the analyzer
  would need `type -t`, i.e. the host's PATH, which is not a project fact and is not reproducible
  across machines. Named here so "we could claim the PATH half" is answered before it is proposed.
