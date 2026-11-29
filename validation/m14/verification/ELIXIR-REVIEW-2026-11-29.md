# ELIXIR — DEEP REVIEW, 2026-11-29 (the last one)

The review that precedes the final round. Every number here was measured on this checkout; the command
that produced it is named beside it. Nothing in this page is a plan — it is what the analyzer IS.

## 1. Population (and a trap)

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx script/m14/incoming-gate.ts elixir ex,exs 0 --dump
• 1,368 admitted files · 5 repos · 0 parse failures   (elixir 568 · gql-absinthe 552 · phoenix 205 · otp 42 · rebar3 1)
```

**The trap, measured.** The lane's spelling set is `.ex, .exs` (`script/m14/language-extensions.ts:154`),
and `incoming-gate.ts elixir ex 0` — `.ex` alone — reports **676 files / 3 repos / 51,266 edges**. Half
the population, silently: `.exs` carries the test suites and the config scripts. Every instrument that
runs this lane must pass `ex,exs`, and the arm below is the two-spelling run.

## 2. The arm

| type | edges | resolved | collRes | amb(decl) | amb(kind) | unresolved | extOK |
| --- | --- | --- | --- | --- | --- | --- | --- |
| calls | 60,543 | 41,932 (69.3%) | 0 | 9,250 | 920 | 9,361 | 0 |
| uses | 4,665 | 1,253 (**26.9%**) | 0 | 2,586 | 1,658 | 826 | 0 |
| contains | 11,342 | 11,342 | 5,671 | 0 | 0 | 0 | — |
| imports | 377 | 261 | 0 | 50 | 25 | 22 | 44 |
| references | 2,566 | 1,879 (73.2%) | 0 | 419 | 392 | 268 | 0 |
| exports | 7,460 | 7,055 (94.6%) | 0 | 405 | 133 | 0 | — |
| extends | 0 | — | — | — | — | — | ruled |
| implements | 285 | 257 (90.2%) | 0 | 0 | 0 | 28 | 0 |
| overrides | 174 | 147 (84.5%) | 0 | 8 | 4 | 19 | 0 |
| instantiates | 1,834 | 129 (**7.0%**) | 0 | 1,567 | 1,566 | 138 | 0 |
| decorates | 0 | — | — | — | — | — | ruled |
| renders | 0 | — | — | — | — | — | ruled |
| mixes_in | 1,367 | 1,204 (88.1%) | 0 | 27 | 27 | 136 | 0 |
| part_of | 0 | — | — | — | — | — | ruled |
| **TOTAL** | **93,669** | **68,515 (73.1%)** | 7,327 | **14,312 (15.3%)** | 4,725 | **10,798 (11.5%)** | **44** |

`extFAIL 0 · bindFAIL 0 · causeFAIL 0`; clause 1 **FAIL**, clauses 2–4 ok.

**44 verified-external rows out of 93,669.** The lane has never used a claim mechanism, and that single
fact is why the residual is shaped the way it is.

## 3. What the residual IS, measured by cause (not by guess)

Each row below is a probe I ran; the figures are counts of NON-RESOLVED rows unless stated.

**A. ONE ENTITY, SEVERAL DECLARATIONS — the key space contradicts Elixir.**
`validation/m14/...`-less probe, `.tmp-ex/dupstruct.ts`, 1,363 files:

- **303 names are published TWICE** as `module` + `struct` in the same file — `defstruct`/`defexception`
  pushes a second symbol named after its own module (`processStruct`, `structSym`).
- **175 `defimpl` symbols, 81 of which duplicate an existing module/class name** — `defimpl JSON.Encoder,
  for: Duration` publishes a `class` symbol named `Duration` (`processDefimpl`, `implName = forTypeAlias`).
- Worst case measured: `Date` is published **four times** (module + struct + two defimpls-for-Date).
- Consequence: `instantiates` amb 1,567 of 1,834 (**85%**), `exports` amb 405, and a share of the 9,250
  ambiguous `calls`. `%ArgumentError{}` alone is 362 ambBoth rows; `%Duration{}` 112.

**B. ARITY IS NOT IN THE IDENTITY — and Elixir dispatches on `name/arity`.**
`.tmp-ex/keyspace.ts`: of 15,316 distinct qualified names, **855 are declared more than once**, and the
top ambiguous targets are exactly the arity-overloaded ones: `Path.join` 2 (join/1, join/2),
`Enum.reduce` 2 (reduce/2, reduce/3), `Process.get` 2 (get/0, get/1), `Kernel.raise` 2 (raise/1, raise/2).
6,915 of the 9,250 ambiguous `calls` are `ambDeclOnly` on targets of this shape. The analyzer ALREADY
carries `metadata.arity` on function symbols and already spells `overrides` targets `Owner.name/arity`
(147/174 resolve) — the identity layer and the `calls` target never got the same rule.

**C. THE LANGUAGE'S OWN MODULES HAVE NO CITATION.**
`.tmp-ex/size.ts` over the dump: **13,112 non-resolved rows name an Elixir standard-library module**
(`Enum` 6,915 amb + 278 unres, `Path` 597 + 275, `Process` 217, `Mix` 199+195, `Kernel`, `File`, `Regex`,
`URI`, `Date`…), and **4,887 of them are in the four repositories that do not declare the language**
only `elixir/` itself contains `Enum`, `Path`, `Kernel`. No `languageNamespace`, `packageScope` or
`ownerMemberAbsent` claim exists anywhere in this analyzer (grep: zero hits), so those rows cannot be
anything but unresolved. This is exactly the mechanism ruby and rust measured (RUBY-D8/D16, RUST-D45),
and the recipient population is already quantified.

**D. THE OTHER HALF OF THE LANGUAGE — ERLANG — IS INVISIBLE.**
3,325 non-resolved rows have an **`:atom` module target** — `:lists`, `:crypto`, `:gen_server`, `:ets`,
`:timer`, `:erlang`, `:os`, `:file`. Elixir's interop half is Erlang/OTP; the analyzer publishes those
calls and never claims them, and no cross-language fact names elixir↔erlang for them.

**E. `uses` IS 27% RESOLVED because a struct FIELD has no addressable name.**
2,586 ambiguous + 826 unresolved. Fields ARE published (`property`, owned by the struct), but a read is
spelled bare (`test`, `status`, `resp_body` — 0 declarations by that spelling) so it can only ever tie
across files. The receiver's type is often PROVABLE from the same function's head (`%User{} = user`,
`def f(%User{status: s})`, `= %{} = m` — the analyzer already computes `mapBoundByScope` for the map case).

**F. The oracle's five gaps** (`differential.ts --lang elixir`, 0% unexplained, 5 MISSING):
`Registry.keys`, `System.endianness`, `Mix.Phoenix.Schema.valid_types`, `TypeHelper.strip_ansi`,
`Kernel.RaiseTest.foo` — the analyzer publishes rows the truth does not derive. Small, but the truth is
the only falsifier that can fail on a wrong emission, so it must be exact.

**G. The doc is stale by a factor of two.** `docs/analyzers/elixir.md` says `calls` 49,007 edges / 536
files, `contains` 9,849/463, `instantiates` 1,187/164, `uses` 2,117/180 — numbers from a 536-file
population. The current arm is 1,368 files and 60,543 calls. Its per-type "resolution" column
(`references 67.7%`, `instantiates 42.8%`, `implements 87.4%`) is not the gate's current reading.

**H. The corpus is bounded and it is honest.** 5 repos, 1,368 files. The `elixir` repo is the language
itself, which is why the stdlib is DECLARED there and why 4,887 of the stdlib-naming rows sit in the
other four repos. Adding app repos would change the denominator; the review states the population rather
than growing it silently.

**I. Gates today.** fixtures **83/83 pass** · mutants **107/107 caught** · differential **0% unexplained,
5 MISSING** · arm clause 1 fail. So the harness is healthy; the ANALYZER's identity model is what is wrong.

## 4. The four exclusions, re-read with the same evidence

| label | current ruling | what the evidence says now |
| --- | --- | --- |
| `extends` | grammar-absence (45 named types, 0 inheritance productions) | **stands** — Elixir has no IS-A; `use` is `mixes_in`, `@behaviour` is `implements`, `defimpl` is `implements`. Re-prove in this round with the served build's node inventory, add the cross-grammar control again. |
| `part_of` | grammar-absence (0 include tokens; `Code.eval_file` 6 sites is runtime) | **stands** — no compile-time inclusion directive exists. Re-prove; keep the 6-site near miss counted. |
| `renders` | grammar-absence (0 template sigils in `.ex`) | **DOES NOT STAND as absence of the RELATIONSHIP** — the corpus carries **164 `.eex` templates** and phoenix controllers call `render/2` with a template name. The construct is expressible in files the ONE TABLE does not route to this lane; the honest options are (a) implement `renders Controller -> template` with a FILE claim verified against the filesystem (no admission needed), or (b) keep the ruling and say the target is unrouted. (a) is measurable and is what "applicable must be there" means. |
| `decorates` | ontological: java's class not rust's (0 `@derive` args are calls) | **NEEDS A SECOND FALSIFIER** — the ruling tested decorator-as-applied-callable (`@derive`), which is rust's shape. Java's shape is an ANNOTATION ON A DECLARATION, and Elixir has it: `@impl true`, `@doc`, `@deprecated`, `@spec` sit directly above a `def`. Count them; if the decorated symbol and the attribute both come out of the tree, `decorates` is implementable and the ruling rests on the wrong falsifier. |

## 5. What "done" will mean for this lane

1. Every applicable label emitted: the ten implemented + `renders` if (a) above measures true +
   `decorates` if the java-shaped falsifier fires; `extends`/`part_of` re-proved absent.
2. Clause 1 as good as the evidence allows: the ambiguous share driven to the corpus's own
   duplicate-name floor, the unresolved share reduced to constructs no evidence class can reach
   (each named, counted, and stated).
3. Every claim carries a falsifier that can fail: a fixture with a positive AND a decoy per mechanism,
   a mutant per mechanism, a census that re-derives the claim from the tree/disk, and the oracle run in
   both directions.
4. The doc re-derived from THIS arm, with the population and the spelling set stated at the top.
