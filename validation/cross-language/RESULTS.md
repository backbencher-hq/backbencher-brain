# Cross-language validation — the proving ground

**Question this answers:** bb claims cross-language code intelligence as its core feature.
Does it work? Measured on real polyglot repositories, not on bb's own 95%-TypeScript repo.

**Headline:** across three real polyglot corpora and **1,646,594 stored edges**, bb
flags **0** cross-language edges — and finds **0** edges whose endpoints are even in
different languages. The precision sample is empty because the population is empty.
Of 49 in-repo Go package hand-offs that should resolve, **0** do.

Measured 2026-12-03, bb 0.2.4, each repo indexed into its own isolated
`BB_DATA_DIR` so the main index was never touched. Every read below opens the
database as `sqlite3.connect('file:...?mode=ro', uri=True)`.

---

## 1. bettercap — COMPLETE ✅

```
cd /home/ishaq2321/bettercap
BB_DATA_DIR=/tmp/xl-bettercap bb index --no-setup
BB_DATA_DIR=/tmp/xl-bettercap bb index --post      # see note
```

The first run's post-processing phases died when another lane rebuilt `dist/`
mid-run at 00:44:18 (`ERR_MODULE_NOT_FOUND` on three hashed chunks). The `--post`
re-run completed clean (`✓ post-processing complete in 493.5s`, `EXIT=0`), so the
numbers below are from a finished derived-data pass — the cross-language phase
recorded its own outcome, `{"outcome":"ok","reason":null,"totalFlagged":0}`.

| metric | value |
|---|---|
| files | 1,985 |
| symbols | 54,799 |
| relationships | 92,665 |
| resolved (`target_symbol_id` bound) | 17,784 (19.2%) |
| **edges with endpoints in different language families** | **0** |
| **`is_cross_language = 1`** | **0** |
| `bridge_mechanism` distribution | `{}` — no mechanism ever fired |
| flagged-without-mechanism / mechanism-without-flag | 0 / 0 (invariant holds) |

Languages (files): xml 1526, go 384, css 26, scss 18, javascript 10, yaml 9,
markdown 4, python 1, objective-c 1, make 1, json 1, html 1.

### Cross-language edges by language pair and mechanism

**None exist.** bb's own family predicate
(`LANG_FAMILY_SF <> LANG_FAMILY_TF`, `cross-language-evidence.ts:708-709`) selects
**zero rows** on this corpus. Verified independently:

```sql
-- any resolved edge whose two endpoint files differ in language, any pair
SELECT COUNT(*) FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file  sf ON sf.id = ss.file_id
  JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  JOIN brain_file  tf ON tf.id = ts.file_id
 WHERE lower(sf.language) <> lower(tf.language);   -- => 0
```

### Precision on the hand-checked sample

**Not applicable — the denominator is zero.** A precision number needs a
non-empty sample; there are no cross-language edges to read. Reporting "100%
precision" or "no false positives" here would be a flattering distortions of an
absent measurement. The honest statement: **there is nothing to be right or
wrong about.**

Note this is *not* the failure mode the campaign expected. The predicted failure
was *fake* edges (bash builtins bound to TS symbols, the literal string "Number"
bound to TS `Number`, build artifacts). On bettercap bb produced **no** edges of
that class either — the older name-collision stamp is genuinely gone. The defect
is the opposite one: the bridge mechanisms now fire on nothing at all.

### Recall against hand-picked known hand-offs

bettercap's real Go↔JS hand-offs are runtime plugin loads that no static index can
see (`plugin.Load(path)` → `plug.Call("onLoad")`, `modules/http_proxy/http_proxy_script.go:26,64`,
and `go:embed ui` at `modules/ui/ui.go:15` feeding `modules/ui/ui/main.js`) — those
are legitimately invisible and are **not** counted against bb.

The hand-offs that *should* be found are the in-repo **Go package imports**, which
are a stated, stored dependency. `main.go` imports:

```
core     -> github.com/bettercap/bettercap/v2/core     (is_external=0)
log      -> github.com/bettercap/bettercap/v2/log      (is_external=0)
modules  -> github.com/bettercap/bettercap/v2/modules  (is_external=0)
session  -> github.com/bettercap/bettercap/v2/session  (is_external=0)
```

| recall measurement | value |
|---|---|
| in-repo import rows (`is_external=0`) | 345 |
| of which `resolved_symbol_id` set | **0 (0%)** |
| distinct in-repo module paths imported | 49 |
| of those that name a real directory of `.go` files | **49 of 49** |
| of those that resolved | **0 of 49** |

Every one of the 49 module paths is a *genuine, unambiguous, in-repo* hand-off —
`.../v2/session` maps to a directory holding 28 `.go` files, `.../v2/modules` to 228.
The index binds none of them. **Recall on hand-picked, provably-resolvable
in-repo hand-offs: 0 of 49 (0%).**

Go itself does resolve: 8,380 cross-file `go → go` edges exist. So the failure is
specific to *cross-language* binding, not to Go resolution in general.

---

## 2. dotnet/aspnetcore — INCOMPLETE ⚠️

```
cd /home/ishaq2321/aspnetcore
BB_DATA_DIR=/tmp/xl-aspnetcore bb index --no-setup
```

**This run did not finish.** It reached 75% (8,914 of 11,875 files, 27m18s) and
then the worker pool failed (`worker IPC error — write EPIPE`, worker retired,
batch requeued) and the process was killed. There is **no**
`last_cross_language_phase` row and **no** `brain_index_status` row — the derived
phases never ran. Numbers below describe the parsed prefix only.

| metric | value (prefix only) |
|---|---|
| files | 9,335 of 11,875 |
| symbols | 133,510 |
| relationships | 847,056 |
| resolved | 11,101 (1.3%) |
| **edges with endpoints in different languages** | **0** |
| `is_cross_language = 1` | 0 |
| imports / resolved | 29,335 / **0** |

Languages: csharp 8456, json 242, markdown 177, yaml 127, bash 91, html 73,
powershell 71, xml 41, protobuf 23, javascript 21, css 10, typescript 1, fsharp 1.

Because the run never reached post-processing, **I cannot claim aspnetcore's 0 is a
measurement of the cross-language phase** — it is the state of a partially built
graph whose resolution phase never completed. What it *does* show is that
`resolveRelationships()` bound only 1.3% of edges and 0 of 29,335 imports, so the
input to any bridge arm is empty regardless.

I could not reproduce the "941 cross-language edges" figure quoted in
`cross-language-evidence.ts` against a finished aspnetcore index; that claim
appears to predate this build and is unverified here.

---

## 3. Android NDK — INCOMPLETE ⚠️ (re-verified below if it lands)

```
cd /home/ishaq2321/Android/Sdk/ndk/28.2.13676358
BB_DATA_DIR=/tmp/xl-android bb index --no-setup
```

I indexed the **NDK root subtree, not all of `/home/ishaq2321/Android`** — that
directory is 6.6 GB and 29,707 files of mostly shipped artefacts
(`Sdk/sources/android-35` is 15,138 Java files against only 4 C++), so the NDK is
the genuinely polyglot part. Fully declared, not hidden.

**This run also did not finish**: it parsed 100% (5,660/5,660, 20m08s) but was
terminated by SIGTERM before its post-processing phases; again no
`last_cross_language_phase` and no `brain_index_status` row.

| metric | value (parsed, pre-post-processing) |
|---|---|
| files | 5,652 |
| symbols | 278,728 |
| relationships | 629,673 |
| resolved | 54,932 (8.7%) |
| **edges with endpoints in different languages** | **0** |
| `is_cross_language = 1` | 0 |
| imports / resolved | 28,526 / **0** |

Languages: c 2119, cpp 1968, python 1455, json 29, markdown 23, bash 12, make 10,
javascript 7, css 6, csharp 4, lua 4, protobuf 4, xml 4, html 2, java 2, toml 2,
objective-c 1.

Same caveat: the resolution phase never finished, so this 0 is "not computed".
It is included because it is the largest genuinely mixed C/C++/Python corpus
available and it agrees with the other two.

---

## 4. VERDICT

**ABSENT.** Not partial — absent.

Across 1,646,594 stored edges in three real polyglot repositories, bb flags **0**
cross-language edges and — the more damning number — contains **0** edges whose
endpoints are even in different languages. Precision cannot be computed because
the sample is empty; recall on 49 provably-resolvable in-repo hand-offs is **0 of
49**.

**The single biggest reason:** cross-language edges can only exist if a
relationship's two endpoints are first *bound* as symbols, and binding is failing
at the source. `resolveSpecifierCandidates()` always builds candidates by
prefixing the importer's directory (`dir/importer-relative/raw`), so an import
specifier that is a **module path** can never match any stored `relative_path`.
Go resolves 0 of 345 in-repo imports this way; aspnetcore resolves 0 of 29,335;
Android NDK 0 of 28,526. With no bound targets there are no cross-language edges
to mark, and the bridge mechanisms are being asked to annotate an empty set. The
four unimplemented mechanisms are a real second defect, but fixing them will not
produce a single edge until module-path and include-path resolution works.

---

## WHY CROSS-LANGUAGE IS EMPTY — the four causes, ranked

**1. `resolveSpecifierCandidates()` prefixes the importer's directory, so
module-path imports can never bind.** The resolver only ever produces
`dir-of-importer + specifier` candidates, which is correct for relative specifiers
(`./x`, `../x`) and structurally incapable of matching a bare module path. Go
writes `github.com/bettercap/bettercap/v2/session`; the resolver looks for
`<dir>/github.com/bettercap/...` and finds nothing. Measured: **1,991 Go imports,
0 resolved**; 49 distinct in-repo module paths, 49 pointing at real directories
of `.go` files, **0 resolved**. The same rule strands Python (`typing`, `sys`,
`os`) and C# (`Microsoft.AspNetCore.Http`, `System.Linq`).

This is the sharpest form of the finding, and it is a census, not a sample
(`queries.sql` #12) — bettercap's **2,057** import specifiers by shape:

| specifier shape | count | can the resolver match it? |
|---|---|---|
| relative (`./x`, `../x`) | **0** | yes — the only shape it supports |
| module path (`net/http`, `github.com/...`) | 1,045 | no |
| bare basename (`fmt`, `typing`) | 1,012 | no |

**Every single specifier in the corpus is in a shape the resolver cannot bind.**
That is the whole mechanism in one table: the resolver supports exactly one
specifier shape, and real polyglot code uses the other two 100% of the time.
Go, Python and C# all express dependencies as module paths; C/C++ as bare
basenames. Only JS/TS-style relative imports work, which is precisely why bb's
own 95%-TS repo was the only place this ever appeared to function.

**2. C/C++ bare-basename includes cannot bind because no include path is stored.**
`#include "dbgutil.h"` is a basename whose real location comes from the compiler's
`-I` flags, which the index does not record. The NDK corpus has **15,355 C/C++
import rows, of which 5,552 (36%) are bare basenames with no `/`**. The code
acknowledges this (`cross-language-evidence.ts:494-510`) and papers over it with a
"declared exactly once" basename rule for the include *chain*, but that fallback is
the only thing standing between this population and nothing. *(The 36,152-of-37,652
figure for aspnetcore is quoted in the source comments; I could not verify it here
because that run died before reaching the C/C++ files.)*

**3. The four declared bridges have no marking call site.** `ffi`, `subprocess`,
`http-contract` and `generated-code` are in the closed vocabulary and read by the
marking SQL (`json_extract(metadata,'$.ffi')`, `metadata.generatedFrom`,
`metadata.bridgeMechanism`), but nothing in `src/` writes those keys onto a
relationship row. The only writer of `ffi: 1` is `real-julia-analyzer.ts:1464`
(Julia `ccall`), and the only `generatedFrom` hit is
`real-elixir-analyzer.ts:3208` writing `generatedFromArity` — a *different key*, so
even that misses. Only `import-path` and `include-chain` can therefore ever fire,
which matches the code exactly. Being implemented now by the xl-bridges lane.

**4. bb's own repository cannot demonstrate the feature at all.** At 95%
TS/JS/MD/JSON it has almost no real language boundary; its 763 differing-language
edges are artefacts (74 bash→TS shell builtins, 266 TS→markdown bound to the string
"Number", 232 TS→JS build output). Any claim validated only against bb's own index
is measuring build noise.

---

## Reproducing

```sh
python3 validation/cross-language/analyze.py bettercap /tmp/xl-bettercap/projects/*/brain.db
python3 validation/cross-language/analyze.py aspnetcore /tmp/xl-aspnetcore/projects/*/brain.db
python3 validation/cross-language/analyze.py android   /tmp/xl-android/projects/*/brain.db
```

`analyze.py` opens each DB read-only and reproduces bb's own language-family
predicate verbatim from `cross-language-evidence.ts:708-709`, so the population it
counts is the same one the product's phase is supposed to mark. Raw SQL:
[`queries.sql`](./queries.sql). Per-repo raw output: `raw-bettercap.json`.
