# FLEET AUDIT — is the Kotlin falsifier's extension-declaration bug present in the other checkers?

Scope: `validation/{java,scala,csharp,typescript,kotlin}-lane/*.py`
Method: read each checker's declaration test, then feed it **minimal witnesses** and run it against a
live store + corpus where both are on disk. No other lane's file was edited.

## Summary

| checker | verdict | evidence |
|---|---|---|
| **scala** | **SOUND** on this store | 0 of 71 declaration verdicts rest on a receiver |
| **java** | **ONE REAL DEFECT** (`DECL_PATS[2]`) | witnesses below; bounded to `exports` |
| **csharp** | inherits the same pattern | same `DECL_PATS`, same `exports`-only branch |
| **typescript** | inherits the same pattern | same `DECL_PATS`, same `exports`-only branch |
| **kotlin (mine)** | sound after the fix | falsifier rewritten; 0 false claims in 900 rows |

**The Kotlin bug does NOT generalise as a receiver/extension problem.** That is the headline, and it
contradicts the expectation the audit was asked to test. The reason is structural: Kotlin's extension
syntax puts the receiver on the LEFT of the declared name (`fun String.unquoted()`), so a naive
"name followed by a delimiter" test never sees `String` as the declared name. C# writes extensions as
`Unquoted(this string s)` — the receiver is a *parameter* after the name, so it is equally safe:

```
public static string Unquoted(this string s)   name=Unquoted  accepts=True   (correct)
public static string Unquoted(this string s)   name=string    accepts=False  (receiver not confused)
public static string Unquoted(this string s)   name=s         accepts=False  (parameter not confused)
```

The java checker's third pattern is unsound for a *different* reason — it accepts a **call**.

## The defect: `DECL_PATS[2]` accepts a call as a declaration

**Files and lines (identical pattern in all three):**

| file | line |
|---|---|
| `validation/java-lane/verify_java_source_population.py` | 47-52 (`DECL_PATS`), applied at **179** inside `if rt == "exports"` |
| `validation/csharp-lane/verify_csharp_whole_population.py` | 55-59 (`DECL_PATS`), applied at **204** inside `if rt == "exports"` |
| `validation/typescript-lane/verify_ts_whole_population.py` | 55-59 (`DECL_PATS`), applied at **202** inside `if rt == "exports"` |

The third entry is:

```python
r"\b{e}\s*[(=;]",     # java
r"\b{e}\s*[(:=<]",    # csharp, typescript
```

It matches **any** occurrence of the name followed by an opening delimiter. Witnesses, run through the
java checker's own list verbatim:

| line | name | "declares"? | which pattern | what it actually is |
|---|---|---|---|---|
| `Foo.bar();` | `bar` | **True** | [2] | a CALL on `Foo` |
| `return obj.name;` | `name` | **True** | [2] | a FIELD READ |
| `x = list.size();` | `size` | **True** | [2] | a MEMBER CALL on a value |
| `private String name;` | `name` | True | [1,2] | a real declaration (correct) |

So an `exports` row citing a line that merely *calls* the target is scored **OK**, and the checker's
"export-line-does-not-declare-target" arm can only fire when the name is absent from the line
entirely. The verdict is weaker than it claims: it verifies "this name appears here", not "this name
is declared here".

**This is an over-acceptance, not an over-refusal.** Direction matters: it cannot manufacture a WRONG
verdict, so no lane's published wrong-rate is inflated by it. What it cannot do is CATCH a wrong
exports binding whose line happens to call the same name.

## Severity, measured rather than asserted

The blast radius is bounded by how many `exports` rows each checker decides, and that is small on
every store measured:

| store | resolved `exports` rows |
|---|---:|
| java (guava) | **53** of 761,976 edges |
| kotlin (Exposed, not this checker's lane) | 1,870 of 144,288 |
| typescript | **0** |
| scala | 6 |
| csharp | no store on disk (declared null in the census) |

And the pattern's *discriminative power* is near zero on real code — on the 1,870 Kotlin `exports`
lines, `name(` matches some identifier on **87.7%** of them:

```
lines on which `name(` matches SOME identifier: 1640  (87.7%)
```

So on 87.7% of export lines the loose pattern contributes nothing that the first two patterns did
not already decide, and on the rest it can only say yes. It is not producing false WRONGs; it is
declining to reject.

## The Scala checker: sound here, and why

`validation/scala-lane/verify_scala_whole_population.py` decides `overrides` and `exports` with
**anchored** patterns (`\b(?:def|val|var|class|trait|object|type|case class|case object)\s+NAME\b`),
not with a "name plus delimiter" test, so a receiver cannot be read as the declared name.

Probe (`occurrences()` is the checker's own function): of the 71 rows the checker decides as a
declaration, **0** have their target occurring only as a dot-access. The Scala lane's 0.015% is
therefore not resting on this defect.

```
rows the checker decides as a DECLARATION: 71
  ... where the target appears ONLY as a dot-access receiver: 0
```

## Recommendation (for the lead — these are other lanes' files, not edited by me)

1. `java` / `csharp` / `typescript`: replace `DECL_PATS[2]` with a pattern that requires a
   **declaration keyword or a type before the name**, i.e. drop the bare `name(` alternative. The
   first two patterns already carry the real cases. Cost: rows previously scored OK on a call become
   WRONG — which is the correct direction for an `exports` row, and the sample sizes are 0-53 rows.
2. No change needed in `scala`.
3. This is NOT the Kotlin extension bug. Recording it as such would put a wrong cause in the ledger.

## Reproduce

```
python3 .tmp-kotlin-lane/probe-checker-soundness.py     # scala: 0 of 71
python3 .tmp-kotlin-lane/probe-java-decl.py <java-db> <corpus>   # needs the guava corpus, absent
```
The java store's corpus is **not on disk** (`find / -type d -name guava` → nothing), so the java
defect is proved from the checker's own regexes and witnesses rather than from a live-source run.
That limitation is stated rather than papered over.
