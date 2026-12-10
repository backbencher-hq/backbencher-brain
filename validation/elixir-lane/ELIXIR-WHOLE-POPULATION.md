# ELIXIR — a whole-population wrong rate, verified per row

**Result: 0.10% wrong (4 wrong of 4,062 decided rows), over 100.0% of the resolved population.**
Zero rows unverifiable. Positive control: **31 of 31** planted wrong bindings detected (100.0%).

| | |
|---|---|
| Store | `.tmp-en4b/elixir/projects/4c0cdc63a51841eb8cf46a245690a52ff12c2d78/brain.db` |
| Store status | `complete` (5,561 edges, 4,062 resolved = 73.0%) |
| Corpus | `.corpus3/elixir-plug` (plug v1.21.0, `fbe082c` + `f6cb9a9` working tree), 84 files |
| Denominator | **4,062** — every resolved row, no sampling |
| Instrument | `validation/elixir-lane/verify_elixir_population.py` |
| Falsifier | `validation/elixir-lane/falsify_elixir_population.py` |
| Raw result | `validation/elixir-lane/population-result.json` |

Both the store and corpus were verified before any measurement: `brain_index_status` reports
`complete` with 84/84 files processed and 0 errors, and the corpus root contains the 42 `.ex`,
36 `.exs` and 1 `.erl` files the store's file table names.

---

## 1. Why the published number had to be replaced

The published figure was **0.00% (0 of 194)** — a 194-row sample of 2,907 checkable rows. That is
the smallest denominator in the fleet, and zero-in-194 bounds the true rate below only ~1.55%. It
was a bound, not a measurement.

Reading the sampler that produced it found a **fourth defect** beyond the three already fixed in
`verify_elixir_wrong_rate.py`, and this one made the number unfalsifiable rather than merely
imprecise. Its per-row decision was:

```python
# verify_elixir_wrong_rate.py:195
if elixir_declares(src, leaf) or leaf in decls.get(tp, set()):
```

`decls` is built at lines 82–85 **from `brain_symbol`** — the store itself. For every resolved row
the target symbol is, by construction, a row of `brain_symbol` in its own file, so the second
disjunct is true unconditionally. **Measured: 2,907 of 2,907 checkable rows satisfy it.** A row
could only be marked WRONG if the store contradicted itself, which it does not. The instrument was
a tautology with a corpus check bolted on, and the corpus check almost never got to speak.

The new instrument removes the store from the verdict entirely: **every verdict below is decided
from corpus text.** The store contributes only the *claim under test* — which file, which line,
which name.

### The three earlier defects, kept because they are still true statements about Elixir

1. **A function is spelled with its arity.** `Plug.HTMLTest.iodata_escape/1` is module
   `Plug.HTMLTest`, function `iodata_escape`, arity 1. Splitting the spelling on `[./:]` takes the
   last segment, which is `"1"` — not a name. That produced the original 60.31%.
2. **A module name and its file name are different spellings.** `Plug.Conn.AlreadySentError` lives
   in `already_sent_error.ex` (CamelCase → snake_case).
3. **A nested module is declared inside another file.** `Plug.Conn.AlreadySentError` is a
   `defmodule` inside `lib/plug/conn.ex:256`, so the basename says `conn` and the module name says
   `AlreadySentError` — both correct.

---

## 2. What makes a row WRONG

Each row must satisfy **two independent facts**, because either one alone can be satisfied by
accident:

- **F1 — the claim is where it says it is.** The target is a real declaration in the target file at
  the recorded line, read from the corpus. Not from `brain_symbol`.
- **F2 — the site says it.** The recorded source line asserts the reference, in the grammatical
  position that relationship type means. A row whose target is real but whose site line never
  mentions it is a **mis-binding**, which is exactly what a wrong rate is supposed to count.

And one check every row runs before its type judge:

- **The spelling channel agrees with the symbol channel.** A row asserting
  `TotallyNotDeclared.fabricated_call/9` cannot be OK just because the symbol it resolved to
  happens to exist. This check was *absent* in the first draft and the control found it — see §5.

### Per-type judgements

| Type | The claim, and how the corpus refutes it |
|---|---|
| `calls` | a call site naming the callee; unqualified must resolve in the same file, qualified must match the target module; declared arity range must admit the called arity; the target kind must be callable |
| `uses` | a member read in that grammatical position; a `struct_field_read` target must be a field the target file actually declares |
| `contains` | the target's declaration line falls inside the source symbol's span; for markdown/YAML the child's qualified path extends the parent's |
| `exports` | declared in the same file; functions must be `def`/`defmacro`/`defdelegate`, never `defp`; for Erlang, present in `-export`/`-export_type` |
| `instantiates` | `%Mod{…}`, `%__MODULE__{…}`, `raise Mod`, `struct(Mod)`, `throw Mod`; the module must be declared |
| `imports` / `mixes_in` / `implements` | the verb (`import` / `use` / `@behaviour`, `defimpl`) is on the site line and the module is declared |
| `overrides` | a `def` whose name matches a `@callback` the behaviour declares |
| `references` | the module is named on the site line; a markdown cross-reference must have its anchor slug linked from the document |

`contains` is judged rather than excluded, so the population is the whole 4,062 rather than 2,907.

---

## 3. Result — whole population, per type

```
relationship     rows     OK  WRONG  UNVERIF   WRONG RATE    decided
calls            1379   1375      4        0        0.29%       1379
contains         1155   1155      0        0        0.00%       1155
uses              740    740      0        0        0.00%        740
exports           431    431      0        0        0.00%        431
references        124    124      0        0        0.00%        124
instantiates       99     99      0        0        0.00%         99
imports            55     55      0        0        0.00%         55
overrides          36     36      0        0        0.00%         36
mixes_in           34     34      0        0        0.00%         34
implements          9      9      0        0        0.00%          9
TOTAL            4062   4058      4        0        0.10%       4062

OVERALL WRONG RATE   0.10%   (4 wrong of 4,062 decided rows)
UNVERIFIABLE         0       (0.0% of the population — never counted as OK)
POPULATION COVERAGE  4,062 of 4,062 resolved rows = 100.0%
```

All ten relationship types the store contains were judged. **Nine types are clean at 0.00%; every
defect in the language is in `calls`.**

---

## 4. The four wrong rows, verified at source

All four are **one defect class**: a `calls` edge resolves a *struct-field read* to the **`@type`
declaration of the same name** instead of to a function — and no function of that name exists
anywhere in the corpus.

### (1) `test/plug_test.exs:87 → lib/plug/conn.ex:173` — `halted`

```
test/plug_test.exs
   86|       assert capture_log(fn ->
   87|                assert Plug.run(conn(:get, "/"), [halter], log_on_halt: :error).halted
   88|              end) =~ "[error] Plug halted in #{inspect(halter)}"

lib/plug/conn.ex
  173|   @type halted :: boolean
```

`.halted` reads the `Plug.Conn` **struct field** `halted`, declared at `conn.ex:224`. The edge
instead targets the `@type` at line 173. A `@type` is never invoked.

### (2) `test/plug/builder_test.exs:95` and `:101` — `assigns` (2 rows)

```
test/plug/builder_test.exs
   95|     assert Sample.call(conn, []).assigns[:stack] == [
  101|     assert Sample.call(conn, [:initial]).assigns[:stack] == [

lib/plug/conn.ex
  169|   @type assigns :: %{optional(atom) => any}
```

The receiver is a **call result** (`Sample.call(conn, []).assigns`), not a variable. The field is
declared at `conn.ex:221`. Two distinct edges, same cause.

### (3) `lib/plug/test.ex:272 → lib/plug/conn.ex:171` — `req_cookies`

```
lib/plug/test.ex
  271|   def recycle_cookies(new_conn, old_conn) do
  272|     req_cookies = Plug.Conn.fetch_cookies(old_conn).req_cookies

lib/plug/conn.ex
  171|   @type req_cookies :: %{optional(binary) => binary}
```

Again a **call-result receiver** (`Plug.Conn.fetch_cookies(old_conn).req_cookies`). The struct field
is declared at `conn.ex:236`.

**No function named `halted`, `assigns` or `req_cookies` exists in the corpus or in the store** —
verified by `grep -rnE "defp? +(halted|assigns|req_cookies)\b"` over every `.ex`/`.exs`, and by a
`brain_symbol` query returning only the `type` and `property` rows. So there is no binding that
could have been meant instead; the edge is wrong.

### The mechanism, read in the analyzer

`real-elixir-analyzer.ts` has two disjoint branches at the same decision point:

- `isMemberAccess` / `memberReadLeaf` (line 2037 / 2172) recognises a field read **only when the
  receiver's first character is lower-case a–z or `%`** — `root[0] >= "a" && root[0] <= "z"`.
- When the receiver does **not** qualify, control falls to the `else` branch at line 623, which
  publishes a `calls` edge via `recordCall(node, t, …)` where `t` is the leaf.

A receiver that is a **call result** (`f(x).field`) or a **subscript** (`m[k].field`) begins with
neither a lower-case letter nor `%`, so `isMemberAccess` returns false and the field read is
published as a **call**. The name is then resolved normally, and the `@type`/`property` row of that
name is a legal resolution target. Four sites in this corpus take that path; the other 740
`uses` rows confirm the correct branch works.

*(Reported, not fixed: `src/ast` is another lane's write scope. The fix is to make
`isMemberAccess` accept `)`/`]`/`}` as a receiver tail, not only a lower-case identifier.)*

---

## 5. The positive control — 31 of 31 caught

`falsify_elixir_population.py` plants known-wrong bindings and confirms the checker fires. It is
built so it cannot cheat:

1. It plants into a **copy** of the corpus; the real corpus is never touched (verified with
   `git status .corpus3/`).
2. It does not reimplement the judge — it **imports the checker itself** and routes every plant
   through the same `judge_row()` the population run uses. An earlier draft called `JUDGES[rel]`
   directly, bypassing the shared spelling gate, and the control correctly reported 3 misses.
3. It plants **both halves of a binding** — the resolved symbol *and* the spelling — because three
   lanes' controls silently tested nothing by planting only one.
4. It plants at **one row per relationship type**, chosen deterministically from the real
   population, so all ten types are exercised.
5. A plant that fails to land in the corpus is reported as **PLANT-FAILED**, not as a pass.

Three plant shapes, because one shape tests one disjunct:

| Shape | What it plants | What it catches |
|---|---|---|
| **A — mis-binding** | retarget the row at a different real symbol the site never mentions | a judge that only checks "the target exists" |
| **B — fabricated target** | point the row at a name nothing declares | a judge that only checks "the site line has this word" |
| **C — falsified spelling** | rewrite `target_external`, keep the resolved symbol | a judge that only checks "the target symbol is real" |
| **D — corpus edit** | delete the callee from the site line in the copy, re-run the checker on the copy | a judge that never reads the corpus at all |

```
planted 31, caught 31, missed 0
CONTROL PASSED — 31/31 planted wrong bindings detected (100.0%), so the checker's WRONG verdict can fire.
```

**The control earned its keep.** On the first run it caught 28/31 and **missed exactly the three
types whose judge ignored the spelling channel** (`contains`, `exports`, `uses`). Those three
judges read only the resolved symbol, so a row asserting a fabricated name was still reported OK.
The fix was to make the spelling-vs-symbol check a **universal gate** in `judge_row()` rather than
a per-type detail. Without the control, those three types would have reported a false 0.00%.

---

## 6. Checker bugs found and fixed while building this instrument

Every one of these was a **false WRONG** on a correct row. They are listed because the pattern is
the finding: on this lane the largest source of apparent defects was the checker's model of the
language, not the store.

| # | Bug | Corpus proof | Rows it falsely called WRONG |
|---|---|---|---|
| 1 | `mentions()` excluded `.` before the token, so `Plug.Conn.Query.encode()` "did not mention encode" | `lib/plug/adapters/test/conn.ex:194` | 387 |
| 2 | Arity parser split `<<h, t::binary>>` on its inner comma | `lib/plug/conn/cookies.ex:52` | 188 |
| 3 | `<<`/`>>` binary brackets uncounted, and char literals `?]`,`?[`,`?;` read as brackets | `lib/plug/conn/query.ex:245`, `utils.ex:368` | 8 |
| 4 | `?` in a predicate name (`quoted?`) eaten as a char literal | `lib/plug/conn/utils.ex:368` | included above |
| 5 | Arity read from a 3-line window, truncating multi-line `def` heads | `lib/plug/parsers.ex:332`, `csrf_protection.ex:339` | 6 |
| 6 | Module regex `[A-Z][\w.]*` greedily swallowed the whole nested name | `lib/plug/conn.ex:256` (`defmodule AlreadySentError`) | 50 |
| 7 | A module spelling split on `.` gave owner/leaf `Plug.Conn`/`Unfetched` | `lib/plug/conn/unfetched.ex:1` | 34 |
| 8 | Markdown/YAML child path compared against the source's **short name**, not its qualified path | `CHANGELOG.md:492`, `.github/workflows/ci.yml:20` | 254 |
| 9 | YAML list elements extend with `[0]`, not `.` | `ci.yml:20` | 26 |
| 10 | Erlang module span is one line, does not enclose its functions | `src/plug_multipart.erl:36` | 30 |
| 11 | `defstruct`/`defexception` keys are declarations (incl. atom form `[:path, …]`) | `conn.ex:223`, `wrapper_error.ex:8` | 27 |
| 12 | `defprotocol` declares a module identity (not only `defmodule`) | `exceptions.ex:4` | 2 |
| 13 | `defimpl X, for: Y` declares a module, named `X.<Y>` | `debugger_test.exs:16` | 3 |
| 14 | `defmacro` is public surface; only `defp`/`defmacrop` are private | `builder.ex:148`, `router.ex:372` | 23 |
| 15 | `%__MODULE__{…}` is a legal instantiation of the enclosing module | `wrapper_error.ex:31` | 1 |
| 16 | A field read's receiver may be a call result or a subscript | `conn_test.exs:72`, `:95` | 17 |
| 17 | Erlang exports types via `-export_type`, a different attribute | `plug_multipart.erl:34` | 1 |
| 18 | One resolved row has a NULL source symbol (file-level `alias`) | `conn.ex:1` | 1 (unverifiable) |
| **19** | **The spelling channel was not checked universally** — found by the control | `contains`/`exports`/`uses` plants | **3 control misses** |

Bugs 1–18 reduced the count from an initial 1,090 (26.94%) to 4. Bug 19 was found by the
falsification control, not by reading output, which is the case for running the control every time.

---

## 7. Limits — stated so the number is not read as more than it is

1. **This is a lower bound on `calls` defects, not a proof of correctness.** F1 and F2 are
   *necessary* conditions. A row that names a real declaration at the right line, on a line whose
   grammar supports the claim, passes — even if a *different* declaration of that name was the
   intended one. Elixir's `defp` is module-private and module boundaries are not modelled here, so
   name shadowing across modules is invisible to this instrument.
2. **`uses` at 0.00% is a weaker claim than `calls` at 0.29%.** 728 of the 740 `uses` rows are
   `usage_contextual` (confidence 0.7): the analyzer publishes a member read whose owner it cannot
   prove. The check verifies the **weaker claim the row actually makes** — that this line reads a
   member of this name — not that the owner is right. The 12 `struct_field_read` rows at 0.9 are
   checked against the file's own `defstruct`.
3. **`contains` is judged structurally, not semantically.** "The target's declaration falls inside
   the source's span" is ownership's necessary condition. A genuine span defect (a symbol whose
   recorded `line_end` is wrong) would be caught; a wrong *choice* among nested siblings would not.
4. **Documentation symbols (203 markdown, 51 YAML) are judged on path structure.** They are real
   rows in the store and are counted; the claim checked is that a heading's dotted path extends its
   parent's. That is the right structural question for a document outline, but it is not an Elixir
   question.
5. **The 4 defects are not fixed here.** `src/ast` is another lane's write scope; the mechanism is
   recorded in §4 and the fix named, but no source file was changed by this lane.
6. **F1's window is ±2 lines** around the recorded declaration line, widened to end-of-file for
   arity. A declaration whose recorded line is off by more than two would be judged WRONG — that
   would be a real store defect anyway, but it is not distinguished from one.
7. **This instrument does not rebuild `dist/`.** It reads the existing store.

---

## 8. Reproducing

```bash
cd <corpus-root>/mcp/backbencher-brain

DB=.tmp-en4b/elixir/projects/4c0cdc63a51841eb8cf46a245690a52ff12c2d78/brain.db
CORPUS=.corpus3/elixir-plug

# the population measurement (writes population-result.json)
python3 validation/elixir-lane/verify_elixir_population.py "$DB" "$CORPUS"

# the positive control (plants into a temp copy; the real corpus is not touched)
python3 validation/elixir-lane/falsify_elixir_population.py

# all wrong rows with reasons
python3 validation/elixir-lane/verify_elixir_population.py "$DB" "$CORPUS" population 100
```

The instrument exits non-zero when any row is WRONG, so a control that plants a defect cannot pass
silently in CI.

---

## 9. Verdict for Axis B

**QUOTABLE.** The population is genuinely whole: 4,062 of 4,062 resolved rows decided, zero
unverifiable, all ten relationship types covered, and the instrument shown to fire (31/31) before
its number was recorded.
