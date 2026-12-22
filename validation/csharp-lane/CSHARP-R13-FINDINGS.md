# C# ROUND 13 — prefix test, qualified_name hazard, and the assembly-list question

Store: `.tmp-csharp-lane/bb-head/projects/7353af29…/brain.db` (MEASURED, Dec 14 17:41)
Corpus: `.corpus2/newtonsoft`, commit `52fa3aef`, 951 `.cs` files
Repo HEAD: `88858d110`

**STORE NOT RE-POSTED THIS ROUND.** The fleet lock is held by `ts-guards` since 2026-12-14 22:27:26
(2h+). I verified no writer is alive — no `brain.db-wal` anywhere grew over a 45-second sample, and the
most recent store mtime is 00:16 — but `index-lock.sh` has **no sanctioned stale-break**, and its own
header says removing a live lock is worse than waiting for a dead one. I did not delete it.
Every new figure below is therefore **MEASURED ON PROBE** or **PROJECTED**, and is labelled.

---

## 0. THE `qualified_name` HAZARD — checked, and my lane is NOT affected

The lead's warning: only java stores a fully-qualified `qualified_name`; C# stores the bare name, so a
pass deriving namespace ownership from it gets an EMPTY set and refuses nothing — silently.

**Measured on the C# store:**

| symbol kind | symbols | `qualified_name` dotted | bare |
|---|---:|---:|---:|
| namespace | 951 | **951** | **0** |

C# namespace symbols carry the full dotted path in **both** `name` and `qualified_name`
(`Newtonsoft.Json.Linq.JsonPath` in each). There are only **42 distinct namespaces**, and the
`brain_symbol.name` route my pass uses is non-empty.

**The tell test the lead specified — "a count that does not move after a fix that should move it":**

| test | result |
|---|---|
| distinct project namespaces my pass builds | **42** (not 0) |
| GAP rows whose target IS a project namespace (must be 0, proves the guard fires) | **0** |
| declared-external rows naming a project namespace (must be 0) | **0** |
| rows the prefix fix claims | **435** — DOES move |

My pass reads `s.name`, not only `qualified_name`, so it was not exposed. Confirmed rather than assumed.

---

## 1. THE PREFIX TEST — run first, as instructed. C# does NOT have java's defect on its GAP.

The exact test specified: *is the target's OWN namespace declared, or is any PREFIX a project TYPE?*

| test | rows |
|---|---:|
| **TOTAL GAP** | **2,763** |
| A. target's OWN namespace is a declared project namespace | **0** |
| B. a PREFIX of the target is a project TYPE | **0** |
| **C. PROJECT CODE (A or B)** | **0** |
| D. target is dotted at all | 435 |

**0 of 2,763.** The bare GAP names are member-position (`ConfigureAwait` 260, `Equal` 181,
`GetValueOrDefault` 114, `base` 111), not namespaces. Java's discriminator moves nothing here —
the same answer kotlin's re-audit reached on its own store.

### 1b. But the defect IS real — in my own guard, on 358 rows already counted by_design

`System.Runtime.Serialization` (124+124 rows), `System.Diagnostics` (54+54) and `System.Runtime` (1)
were refused by the OLD parent guard because the corpus polyfills their CHILDREN
(`System.Runtime.Serialization.Formatters`, `System.Diagnostics.CodeAnalysis`,
`System.Runtime.CompilerServices`). Verified: the corpus declares
`namespace System.Runtime.Serialization.Formatters` and declares **no exact**
`namespace System.Runtime.Serialization`.

Fixed with java's rule (own namespace declared, or a prefix is a project TYPE), committed previously:

| | rows |
|---|---:|
| refused by the old parent guard, now declared | **358** |
| of which symbol-source / file-level | 179 / 179 |
| plus arm-2 qualified rows unblocked | 77 |
| **total newly external** | **435** |

**MEASURED ON PROBE** (`probe/pfx.db`): declared 435 of 358 scanned, `refutedParent` now 0.

Java's three controls, applied:

| control | this lane |
|---|---|
| positive: claimed rows cite the target on their own line | **179+179+269 = 100.00%**, 0 off |
| negative: claimed rows whose target is project code | **0** |
| regression: existing claims flipped | **0** — arm-1/2/3 counts unchanged (1,892 / 192 / 8,130) |

---

## 2. THE 677 ARITY REBIND — wired, verified on probe, post not yet run

The lead fixed a real build blocker in my wiring (`projectPath` does not exist in `runPostProcessing`);
it is now `deriveProjectRoot` and **skips rather than guesses**. Verified my store CAN answer it:
`path` minus `relative_path` = `<corpus-root>/mcp/backbencher-brain/.corpus2/newtonsoft/`.

**MEASURED ON PROBE**, re-confirmed this round with the current module:

| outcome | rows | % of 2,358 |
|---|---:|---:|
| **resolved** | **677** | **28.71%** |
| ambiguous (same arity, differ by TYPE) | 1,300 | 55.13% |
| arity unreadable (multi-line) | 380 | 16.12% |
| no matching overload | 1 | 0.04% |

**Rebind assertion:** resolved 45,986 → 46,663, **Δ = 677 == `out.resolved`** exactly.
Falsified: **677/677 = 100.00%** on-line, **677/677** correct owner, planted wrong-target row stays
unbound. This is a **real resolution gain**, unlike the arm-3 relabel.

---

## 3. THE 10,429 BARE REFS — properly classified, and the answer is NOT an assembly list

The population has moved since that figure was written (arm 3 and the arity work consumed rows).
Measured now: **2,299 bare-name GAP rows** (calls 2,271, decorates 27, instantiates 1). Classified by
what decides them:

| class | rows | what decides it |
|---|---:|---|
| qualifier is a LOCAL/receiver expression (`generator`, `reader`, `manager`, `doc`) | 1,096 | receiver typing — the schema decision, closed by the lead |
| qualifier is a project type (static call, needs receiver resolution) | 856 | arity/type on the call site |
| no call expression recorded | 177 | nothing in the store |
| **name starts with a declared PACKAGE root** | **0** | — |

### Is an assembly list derivable? Yes — and it would buy ZERO rows

`.csproj` files exist in the corpus (4 of them) and DO declare packages:

```
Autofac · BenchmarkDotNet · FSharp.Core · Microsoft.NET.Test.Sdk · Microsoft.SourceLink.GitHub
Moq · NUnit · NUnit3TestAdapter · System.Buffers · System.Collections.Immutable
System.ValueTuple · xunit · xunit.runner.visualstudio
```

**13 packages. Measured against the GAP: `0` rows name any of them.** The GAP is dominated by BCL
types (`System.String`, `System.IO.*`) and test-framework members, which come from the **framework
reference assemblies**, not from `PackageReference` entries. A `.csproj`-derived assembly list would
therefore classify **0 rows** — it answers a question nobody is asking.

The honest conclusion: **the 2,299 are not blocked on an assembly list at all.** They are blocked on
receiver/static typing (1,952 of 2,299) or carry no call expression (177).

---

## 4. MEASURED vs PROJECTED

| number | status |
|---|---|
| 358 parent-refused rows now declared external | **MEASURED ON PROBE** |
| 435 total newly external (358 + 77) | **MEASURED ON PROBE** |
| 677 arity rows | **MEASURED ON PROBE** |
| prefix test 0/2,763 | **MEASURED** (read-only on the store) |
| package list covers 0 GAP rows | **MEASURED** |
| store row after a re-post | **PROJECTED** |

PROJECTED store row once a `--post` can run (do NOT enter in the fleet table until measured):

```
edges 108,258 · resolved 44,166 · external 12,555 · by_design 48,774 · GAP 2,763
```
RAW **40.17% → 40.81%**; NET **51.37% → 52.63%**.
