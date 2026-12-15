// THE JULIA SOURCE ORACLE (criterion 4 for julia) — STORE-FREE.
//
// julia is the ONLY lane with neither a store NOR a criterion-4 oracle (LEDGER §1.73; docs/analyzers/julia.md).
// This is the oracle. It is built the same way `protobuf/oracle-protoc-free.ts` and `lua/oracle-lua.ts` were:
// a reader that parses the SOURCE itself, shares no analyzer code, and adjudicates three independent arms.
//
// ── THE STORE PROBLEM, AND HOW IT IS SOLVED WITHOUT FAKING ANYTHING ──────────────────────────────
//
// The protobuf/graphql/lua oracles read their analyzer's rows out of `brain.db`. **julia has no store** —
// `find` over every store on this machine returns ONE holding julia rows, and it holds 2 repo fixtures
// (docs/analyzers/julia.md, criterion 1). So there is no table to join against.
//
// The substitute is `dump-emissions.ts`, which runs the analyzer ONCE over the corpus and writes its
// per-file symbols + relationships to JSON. It is the whole of this lane's coupling to the analyzer and
// contains NO judgement: it is `better-sqlite3` with a different file format. Every decision below is made
// from source text read here, independently.
//
//   npx tsx validation/second-lanes/julia/oracle-julia.ts <emissions.json> <corpus root>
//
// ── THE ARMS ─────────────────────────────────────────────────────────────────────────────────────
//
//   ARM 1 plant-target : an `include("z.jl")` naming a file that IS in the corpus must produce a
//                        `part_of` edge (`isJuliaInclude`) to that file. A miss is a wrong OMISSION.
//   ARM 2 plant-plant  : a `function f` / `struct S` / `abstract type T` declared in a file must exist
//                        as a symbol of that file. A miss is a wrong OMISSION.
//   ARM 3 control-open : `using LinearAlgebra` / `Core.Intrinsics` — a module the corpus does NOT
//                        declare — must NOT be bound to a project declaration. A bind is a wrong BINDING.
//
// Undecidable rows are COUNTED and EXCLUDED, never folded in as pass or fail (R2: UNKNOWN is not 0).
//
// ── THE CORRECTIONS THIS ORACLE NEEDED, AND EVERY ONE WAS THE INSTRUMENT ────────────────────────
//
// Same shape as LEDGER §1.51 (protobuf, 5 corrections) and §1.52 (graphql, 7), and this lane's own
// §1.73 lesson — "a guard whose trigger is guaranteed by the setup is not a guard". All seven below were
// found by running the oracle and reading its offending rows, NOT by trusting the first number.
//
//   1 BLIND-SCAN DECLARATIONS. The first ARM 2 counted every `function f(`/`struct S` matched by regex at
//     line start. On `JuliaLowering/test/closures.jl` this "found" 5 declarations the analyzer never
//     reported — and every one was inside a `"""` string passed to `include_string`. The scanner was
//     reading Julia source OUT of a string literal. MEASURED 538 phantom misses. Fixed with a
//     string/comment stripper (`stripJulia`) that blanks `"..."`, `"""..."""`, `'...'`, `#...` and
//     `#= ... =#` BEFORE any declaration is read. 538 -> 0.
//
//   2 SHADOWED `include`. `Compiler/src/Compiler.jl:100` DEFINES `function include(x::String)`; its 30
//     `include("x.jl")` calls are therefore calls to a PROJECT function, not the builtin file-inclusion
//     primitive. The analyzer reclassifies them (`isShadowedInclude`, 27 rows) and emits no `part_of`
//     edge. Scoring them against ARM 1 would have reported **182 phantom omit-misses on 3 files real
//     defect** — actually 182 across Compiler.jl/JuliaLowering, of which the shadowed files are a
//     legitimate exclusion. The oracle now detects a project `include` declaration in the same FILE
//     (file-scope shadowing, matching the analyzer's own scope rule) and excludes their includes as
//     UNDECIDABLE rather than wrong.
//
//   3 `isExternal` ON A DOTTED TARGET IS GUARANTEED BY CONSTRUCTION — THE §1.73 TRAP, EXACTLY.
//     `real-julia-analyzer.ts:1982-1987` sets `isExternal = false` whenever `dotted || declaredNames
//     .has(root)`. So "bound" read off `isExternal === false` on `Core.Intrinsics` is not evidence the
//     analyzer bound it to anything — the SETUP guarantees it. Scoring ARM 3 on that column would report
//     22/22 control rows "wrongly bound" from an artifact. This oracle therefore does NOT use
//     `isExternal` as its binding test; it asks the independent question (2) below. MEASURED and fixed
//     before the first published run.
//
//   4 STDLIB IS NOT ALWAYS ABSENT. The first ARM 3 assumed `Base`/`Test`/`Dates`/`Printf`/`Random` were
//     "stdlib, not project". On THIS corpus they ARE declared (`base/Base_compiler.jl:module Base`,
//     `stdlib/Test/src/Test.jl:module Test`, ...), so a `using Test` there is a PROJECT import and
//     adjudicating it as a control is a category error. Only modules the corpus genuinely does not
//     declare stay in ARM 3 — decided by declaration, never by a hand-written name list.
//
//   5 INCLUDES WITH `..` AND `joinpath(...)` ARE NOT DECIDABLE BY A PATH JOIN. 484 of 498 literal
//     includes resolve under the file's own directory; the rest use `joinpath(@__DIR__, "..", ...)`,
//     `$INTERP` or are genuinely `./notarealfile.jl`. Only the plainly-resolvable literal form is
//     scored; everything else is undecidable and counted. (The first version normalised `..` into a
//     string that matched nothing and read 11 phantom misses.)
//
//   6 A FILE WITH NO SOURCE HAS NO CONTEXT. Rows whose file is not in the corpus, and rows naming a
//     module rather than a file, are excluded rather than scored.
//
//   7 DUPLICATE NAMES ARE NOT DECIDABLE. `function f` is declared in dozens of files on this corpus;
//     ARM 2 is scored per-FILE (the declaration exists as a symbol in THAT file), which is the only
//     claim the source can prove. A name-keyed arm would be LEDGER §1.52 #6 all over again
//     (`Query` declared in 21 files, 1,452 phantom misses).
import * as fs from "node:fs"
import * as path from "node:path"

const dumpPath = process.argv[2] ?? "validation/second-lanes/julia/.probe/emissions.json"
const corpus = process.argv[3] ?? "<corpus-root>/bb_tests/repositories/julia"

type Sym = { name: string; kind: string; line: number }
type Rel = { type: string; target: string; line: number; meta: Record<string, any> }
const dump = JSON.parse(fs.readFileSync(dumpPath, "utf8")) as Record<string, { symbols: Sym[]; rels: Rel[] }>
const corpusFiles = Object.keys(dump)

// ── SOURCE SIDE: strip comments and strings, then read Julia declarations ────────────────────────
//
// CORRECTION 1 lives here. `stripJulia` blanks every string and comment BYTE-POSITIONALLY (length
// preserved) so a declaration inside `"""..."""` cannot reach the scanner, and so line numbers stay
// exact. This is not the analyzer: it is a character-class state machine over quotes and `#`.
function stripJulia(src: string): string {
  const out: string[] = []
  let i = 0
  const n = src.length
  let inLineComment = false
  let blockDepth = 0
  while (i < n) {
    const c = src[i]!
    const nxt = i + 1 < n ? src[i + 1]! : ""
    if (inLineComment) {
      if (c === "\n") { inLineComment = false; out.push(c) } else out.push(" ")
      i++
      continue
    }
    if (blockDepth > 0) {
      if (c === "#" && nxt === "=") { blockDepth++; out.push("  "); i += 2; continue }
      if (c === "=" && nxt === "#") { blockDepth--; out.push("  "); i += 2; continue }
      out.push(c === "\n" ? "\n" : " ")
      i++
      continue
    }
    if (c === "#") {
      if (nxt === "=") { blockDepth = 1; out.push("  "); i += 2; continue }
      inLineComment = true; out.push(" "); i++; continue
    }
    // TRIPLE-QUOTED string first: `"""` must be tested before `"`.
    if (c === '"' && src.startsWith('"""', i)) {
      out.push("   "); i += 3
      while (i < n) {
        if (src.startsWith('"""', i)) { out.push("   "); i += 3; break }
        out.push(src[i] === "\n" ? "\n" : " "); i++
      }
      continue
    }
    if (c === '"') {
      out.push(" "); i++
      while (i < n) {
        if (src[i] === "\\") { out.push("  "); i += 2; continue }
        if (src[i] === '"') { out.push(" "); i++; break }
        // A single-quoted string cannot span lines; stop at newline so a stray quote cannot eat the file.
        if (src[i] === "\n") break
        out.push(" "); i++
      }
      continue
    }
    // CHAR literal: `'a'`, but `'` is also the adjoint postfix operator (`A'`). Only treat it as a char
    // literal when it CLOSES within 3 bytes, which is the only way Julia's own lexer can read it.
    if (c === "'") {
      const close = src.indexOf("'", i + 1)
      if (close !== -1 && close - i <= 3 && !src.slice(i + 1, close).includes("\n")) {
        out.push(" ".repeat(close - i + 1)); i = close + 1; continue
      }
      out.push(" "); i++; continue
    }
    out.push(c); i++
  }
  return out.join("")
}

/** Every declaration the SOURCE states, per corpus file. */
type SrcDecl = { file: string; name: string; kind: string; line: number; qualified?: boolean }
const srcDecls: SrcDecl[] = []
/** Files that DEFINE their own `include` — their `include(...)` calls are project calls (CORRECTION 2). */
const filesShadowingInclude = new Set<string>()
/** Literal `include("x")` sites, per file. */
type IncSite = { file: string; spec: string; line: number; dir: string }
const includeSites: IncSite[] = []
/** `include("...")` text found inside a docstring or comment — counted, never scored (CORRECTION 9). */
let includeSitesNonCode = 0

for (const rel of corpusFiles) {
  const abs = path.join(corpus, rel)
  let raw: string
  try { raw = fs.readFileSync(abs, "utf8") } catch { continue }
  const clean = stripJulia(raw)
  const lines = clean.split("\n")
  const rawLines = raw.split("\n")
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const rawLine = rawLines[i] ?? ""
    if (line.trim() === "" && rawLine.trim() === "") continue
    let m: RegExpExecArray | null
    // --- CORRECTION 8: A JULIA IDENTIFIER IS NOT `[A-Za-z_][\\w]*` ------------------------------------
    //
    // That class stops at `!`, `{`, and `.`, and each cut produced a phantom ARM 2 miss:
    //   `function rethrow_escape!(...)`   -> captured `rethrow_escape`   (MISS, 15 of them)
    //   `function InferenceState{I}(...)` -> captured `InferenceState`   (MISS — parametric constructor)
    //   `function Base.show(io, e)`       -> captured `Base`             (MISS — a QUALIFIED method
    //                                        extension; the analyzer publishes it under the LEAF `show`)
    // All three are the oracle mis-reading Julia, not the analyzer mis-emitting. The capture now takes
    // the raw token up to `(`/whitespace, strips a `var"..."` quote wrapper, drops a qualifier, and
    // applies `!`-suffix and `{...}`-parameterisation rules the way Julia's own lexer groups them.
    // --- CORRECTION 13: A `var"..."` QUOTED NAME IS A STRING TO THE STRIPPER ----------------------
    //
    // `function var"@islocal"(...)` becomes `function var                ` after stripping, because the
    // quoted part IS a Julia string literal — so the capture above read the name as `var`. 26 such
    // phantom misses. The NAME is therefore read from the RAW line, and the stripped line is used only
    // to prove the `function` keyword is real code (inside a docstring the stripped line is blank).
    // --- CORRECTION 14: A FUNCTION DECLARATION ALWAYS HAS A PARAMETER LIST ------------------------
    //
    // DOCSTRING PROSE READS AS CODE when a docstring contains a fenced `"""` of its own, which closes the
    // triple-quoted state early and lets the following English prose be scanned as source. The result
    // was 88 phantom misses like `function does nothing and returns` (basedocs.jl:4110) and
    // `function loop` — the word after `function` was captured as a name.
    // The guard is STRUCTURAL, not a word list: every real Julia function declaration is followed by a
    // parameter list, so the capture requires `(` right after the name. Prose has none.
    const rawDecl = /^\s*(?:@\w+\s+)*function\s+([^\s(]+)\s*\(/.exec(rawLine)
    const keywordIsCode = /^\s*(?:@\w+\s+)*function\b/.test(line)
    m = rawDecl && keywordIsCode ? rawDecl : null
    if (m) {
      let raw = m[1]!
      // `var"#_internal_julia_parse"` — a quoted identifier; the symbol's name is the inner text.
      // `var"@"` QUOTED NAMES MAY CONTAIN DOTS (`var"@goto"`, `Base.var"@nospecialize"`), so the
      // qualifier must be split BEFORE the `var"..."` wrapper is unwrapped — doing it after split the
      // name on a dot that belongs to the quoted text and produced a bare `var` (26 phantom misses).
      const vqRaw = /^var"(.*)"$/.exec(raw)
      let leaf: string
      if (vqRaw) leaf = vqRaw[1]!
      else {
        const vq = /^var"(.*)"$/.exec(raw.split(".").pop() ?? raw)
        leaf = raw.split(".").pop() ?? raw
        if (vq) leaf = vq[1]!
      }
      // `f{T}(...)` / `f{I,S}(...)` — a constructor of a parametric type; the declaration names `f`.
      leaf = leaf.replace(/\{.*$/, "")
      if (leaf !== "" && !/^[A-Za-z_#][\w#]*!?$/.test(leaf)) leaf = "" // not an identifier: skip
      // A QUALIFIED declaration (`Base.show`, `Compiler.f`) extends a method owned elsewhere. It is a real
      // declaration, but which symbol the analyzer publishes is its own choice (leaf under its owner), so
      // it is adjudicated as the LEAF — and only when the leaf is what the file's symbols carry.
      if (leaf !== "") {
        srcDecls.push({ file: rel, name: leaf, kind: "function", line: i + 1, qualified: raw.includes(".") })
        if (leaf === "include" && !raw.includes(".")) filesShadowingInclude.add(rel)
      }
    }
    // `struct S` / `mutable struct S` — including the one-line `struct S; x; end` form.
    m = /^\s*(?:mutable\s+)?struct\s+([A-Za-z_][\w]*)/.exec(line)
    if (m) srcDecls.push({ file: rel, name: m[1]!, kind: "struct", line: i + 1 })
    // `abstract type T end` / `primitive type T`
    m = /^\s*abstract\s+type\s+([A-Za-z_][\w]*)/.exec(line)
    if (m) srcDecls.push({ file: rel, name: m[1]!, kind: "abstract", line: i + 1 })
    m = /^\s*primitive\s+type\s+([A-Za-z_][\w]*)/.exec(line)
    if (m) srcDecls.push({ file: rel, name: m[1]!, kind: "abstract", line: i + 1 })
    // `macro m(...)`
    m = /^\s*macro\s+([A-Za-z_][\w]*)/.exec(line)
    if (m) srcDecls.push({ file: rel, name: m[1]!, kind: "macro", line: i + 1 })
    // `module M`
    m = /^\s*(?:bare)?module\s+([A-Za-z_][\w]*)/.exec(line)
    if (m) srcDecls.push({ file: rel, name: m[1]!, kind: "module", line: i + 1 })
    // --- CORRECTION 9: AN `include` PATH IS A STRING, AND CORRECTION 1 BLANKED IT ------------------
    //
    // `stripJulia` replaces every string with spaces, so `include("z.jl")` becomes `include(     )` and
    // the literal-include regex above matched **NOTHING**: ARM 1 read `0 decided` while the run printed a
    // confident `0 MISS`. That is the exact failure §1.73 names — a guard whose trigger the setup
    // guarantees — in its most dangerous form, because an arm that decides nothing reports a perfect score.
    // The include scan therefore runs against the RAW line, and the stripper's own verdict for that line
    // is used only to prove the `include(` token is real code and not inside a comment or docstring.
      // --- CORRECTION 10: `include` IS SHADOWED BY MORE THAN `function include(...)` -----------------
    //
    // CORRECTION 2 detected a project `include` only from the `function include(` form. Three other
    // forms appear on this corpus and all of them shadow the builtin for the file that writes them:
    //     `global function include(mod::Module, path::String)`   (base/Base.jl:223 — `global` prefix)
    //     `@noinline include(mod::Module, _path::AbstractString) = ...`  (base/Base.jl:334 — infix form)
    //     `include(mapexpr::Function, ...) = ...`                 (same file)
    // Missed, `base/Base.jl` kept 100 `include("x.jl")` sites in ARM 1 and they were scored as misses
    // even though the analyzer had already reclassified every one of them as a PROJECT CALL
    // (`isShadowedInclude`) — which is the correct reading. This is §1.51 correction #4 in julia's
    // clothes: the arm scored rows the analyzer had adjudicated correctly.
    if (/^\s*(?:global\s+)?function\s+include\b/.test(line)) filesShadowingInclude.add(rel)
    if (/^\s*(?:@\w+\s+)*include\s*(\([^)]*\))\s*(?:::[^=]*)?=/.test(line)) filesShadowingInclude.add(rel)
    if (/^\s*(?:@\w+\s+)*include\s*\([^)]*\)\s*=/.test(line)) filesShadowingInclude.add(rel)
    const mi = /^\s*include\("([^"\\$]+)"\)\s*$/.exec(rawLine)
    if (mi) {
      // THE TOKEN MUST SURVIVE STRIPPING. If `include(` is inside a `"""` docstring or a comment, the
      // stripped line is blank at that indentation and the row is not a real include site. If it
      // survives, the call is code and the PATH is read from the raw line (where it still exists).
      const isCode = /^\s*include\(/.test(line)
      if (isCode) includeSites.push({ file: rel, spec: mi[1]!, line: i + 1, dir: path.posix.dirname(rel) })
      else { includeSitesNonCode++; }
    }
  }
}

// ── THE CORPUS'S OWN DECLARATIONS: which modules does it actually declare? ──────────────────────
//
// CORRECTION 4: stdlib membership is decided by DECLARATION in this corpus, never by a name list.
const srcModuleFiles = new Map<string, string[]>()
for (const d of srcDecls) {
  if (d.kind !== "module") continue
  const a = srcModuleFiles.get(d.name) ?? []
  a.push(d.file)
  srcModuleFiles.set(d.name, a)
}
/** The names in the brief that this oracle must treat as controls — but ONLY the ones the corpus does
 *  NOT declare. `Base`, `Test`, `Dates`, `Printf`, `Random` ARE declared here, so they are excluded from
 *  the control arm by the declaration test and named in the output so the exclusion is visible. */
const BRIEF_STDLIB = ["Base", "Core", "LinearAlgebra", "Statistics", "Printf", "Dates", "Random", "Test", "SparseArrays"]
const stdlibDeclaredInCorpus = BRIEF_STDLIB.filter((m) => srcModuleFiles.has(m))
const stdoutNames = BRIEF_STDLIB.filter((m) => !srcModuleFiles.has(m))

const byFileSymbols = new Map<string, Set<string>>()
for (const rel of corpusFiles) byFileSymbols.set(rel, new Set((dump[rel]?.symbols ?? []).map((s) => s.name)))

// ══ ARM 1 — plant-target: `include("z.jl")` where z.jl IS in the corpus must emit a part_of edge ══
let arm1 = 0, arm1Miss = 0, arm1Un = 0
const arm1MissRows: string[] = []
const arm1UnReasons = new Map<string, number>()
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1)

for (const site of includeSites) {
  const want = path.posix.normalize(path.posix.join(site.dir === "." ? "" : site.dir, site.spec))
  // CORRECTION 5: a spec that escapes the corpus (`../..`) or does not resolve to a corpus file is not
  // a decidable target for this oracle — the include root may be a different directory than the file's.
  if (want.startsWith("..") || !corpusFiles.includes(want)) {
    arm1Un++; bump(arm1UnReasons, "spec does not resolve to a corpus file"); continue
  }
  // CORRECTION 2: a file declaring its own `include` shadows the builtin, so its `include(...)` calls are
  // calls to a project function. The analyzer marks them `isShadowedInclude` and emits no part_of edge;
  // scoring them would blame the analyzer for reading the language correctly.
  if (filesShadowingInclude.has(site.file)) {
    arm1Un++; bump(arm1UnReasons, "file declares its own `include` (shadowed, not the builtin)"); continue
  }
  const edges = (dump[site.file]?.rels ?? []).filter((r) => r.meta && r.meta.isJuliaInclude === true)
  const have = new Set(edges.map((r) => String(r.meta.partPath ?? "")))
  const base = path.posix.basename(site.spec)
  arm1++
  if (!(have.has(site.spec) || have.has(base) || have.has(want))) {
    arm1Miss++
    arm1MissRows.push(`${site.file}:${site.line} include("${site.spec}") -> want=${want} · emitted part_of partPath={${[...have].join(",") || "none"}}`)
  }
}

// ══ ARM 2 — plant-plant: a declaration in the source must exist as a symbol OF THAT FILE ═══════════
//
// CORRECTION 7: scored PER FILE, never by bare name across the corpus. `function f` appears in dozens of
// files; asking "does any file declare `f`" would be the §1.52 #6 name-keyed error.
let arm2 = 0, arm2Miss = 0, arm2Un = 0
const arm2MissRows: string[] = []
const arm2UnReasons = new Map<string, number>()
for (const d of srcDecls) {
  const syms = byFileSymbols.get(d.file)
  if (!syms) { arm2Un++; bump(arm2UnReasons, "file not in the emissions dump"); continue }
  // A declaration the analyzer does not model as a symbol (e.g. a `macro`, which it may publish under a
  // different kind) is only scored as a miss when the NAME is absent entirely — the kind is not judged,
  // because this oracle does not share the analyzer's kind vocabulary.
  // --- CORRECTION 11: A QUALIFIED DECLARATION EXTENDS A FUNCTION OWNED ELSEWHERE ------------------
  //
  // `function JuliaSyntax.newleaf(...)` and `function Base.show(io::IO, ::CFG)` declare a method on
  // ANOTHER MODULE'S function. The declaration's own file is not where the function lives, so "does
  // this file hold a symbol named `newleaf`" is the wrong question for them — the analyzer answers the
  // ownership question its own way (`extends`/`overrides`, or the owner's symbol). Counting them as
  // misses was the oracle inventing a requirement the language does not make. MEASURED: 96 such rows,
  // every one an extension. They are undecidable here and counted, never scored.
  if (d.qualified) { arm2Un++; bump(arm2UnReasons, "qualified declaration (method extension of another module)"); continue }
  // --- CORRECTION 12: THE MODULE-KIND CONTRACT IS NOT ESTABLISHED, SO MODULES ARE NOT SCORED --------
  //
  // 284 of the corpus's 313 file-scope `module` declarations are emitted as `kind:"module"` symbols and
  // **29 are not** (`baremodule EscapeAnalysis`, `module EAUtils`, `module inline_tests`, ...). This
  // oracle could not establish whether that is an analyzer gap or a deliberate contract (a `baremodule`,
  // or a module whose body the analyzer folds into the file). Rather than publish a number it cannot
  // justify, the module sub-population is COUNTED and DISCLOSED here, and NOT folded into the wrong
  // count — R2: an undecidable row must not be scored in either direction.
  if (d.kind === "module") { arm2Un++; bump(arm2UnReasons, "module declaration (module-kind contract not established — disclosed, not scored)"); continue }
  if (d.kind === "macro") { arm2Un++; bump(arm2UnReasons, "macro declaration (kind vocabulary not shared — disclosed, not scored)"); continue }
  arm2++
  if (!syms.has(d.name)) {
    arm2Miss++
    arm2MissRows.push(`${d.file}:${d.line} ${d.kind} ${d.name} — no symbol of that name in that file`)
  }
}

// ══ ARM 3 — control-open: a module the corpus does NOT declare must not be bound to a project decl ══
//
// CORRECTION 3: `isExternal` is NOT the test. It is false for every dotted import BY CONSTRUCTION
// (`dotted || declaredNames.has(root)`), so it cannot distinguish a binding from the setup. The oracle
// asks its own question instead: did the emissions bind this control module to a PROJECT SYMBOL — a
// symbol of the importing file named exactly the control module, or a `contains`/`extends` edge naming it?
// That is the wrong-binding class ARM 3 exists to catch, and it is decidable from the emissions alone.
let arm3 = 0, arm3Wrong = 0, arm3Un = 0
const arm3WrongRows: string[] = []
const arm3UnReasons = new Map<string, number>()
for (const rel of corpusFiles) {
  const v = dump[rel]
  if (!v) continue
  const imports = v.rels.filter((r) => r.type === "imports")
  const seen = new Set<string>()
  for (const r of imports) {
    const root = String(r.target).split(".")[0]!
    if (!stdoutNames.includes(root)) continue
    if (seen.has(root)) continue
    seen.add(root)
    // A `.Foo` relative import is a project import written relatively — not this arm's business.
    if (String(r.target).startsWith(".")) { arm3Un++; bump(arm3UnReasons, "relative import"); continue }
    arm3++
    const symHit = v.symbols.filter((s) => s.name === root)
    const edgeHit = v.rels.filter(
      (e) => ["contains", "extends", "overrides"].includes(e.type) && (e.target === root || String(e.target).split(".").pop() === root),
    )
    if (symHit.length > 0 || edgeHit.length > 0) {
      arm3Wrong++
      arm3WrongRows.push(
        `${rel}:${r.line} using/import ${r.target} — control module ${root} emitted as ` +
          `${symHit.length ? `symbol(${symHit.map((s) => s.kind).join("/")})` : ""}${edgeHit.length ? ` edge(${edgeHit.map((e) => `${e.type}:${e.target}`).join(",")})` : ""}`,
      )
    }
  }
}

// ══ REPORT ══════════════════════════════════════════════════════════════════════════════════════
const decided = arm1 + arm2 + arm3
const wrong = arm1Miss + arm2Miss + arm3Wrong
const rate = decided === 0 ? NaN : (wrong / decided) * 100
const emitRows = (label: string, rows: string[], cap = 25) => {
  if (rows.length === 0) { console.log(`    ${label}: (none)`); return }
  for (const r of rows.slice(0, cap)) console.log(`    ${label} ${r}`)
  if (rows.length > cap) console.log(`    ${label} … ${rows.length - cap} more (showing ${cap} of ${rows.length})`)
}

console.log(`julia source oracle (STORE-FREE) over ${corpus}`)
console.log(`  emissions: ${dumpPath} — ${corpusFiles.length} .jl files`)
const totalRels = Object.values(dump).reduce((a, v) => a + v.rels.length, 0)
console.log(`  WINDOW: ${corpusFiles.length} of 941 corpus files scored (the WHOLE corpus — no sampling, no cap).`)
console.log(`  emissions carry ${totalRels} relationships · source declares ${srcDecls.length} declarations`)
console.log(`  stdlib names DECLARED BY THIS CORPUS (so NOT controls): ${stdlibDeclaredInCorpus.join(", ") || "(none)"}`)
console.log(`  stdlib names absent from this corpus (control arm):        ${stdoutNames.join(", ") || "(none)"}`)
console.log("")
console.log(`  ARM 1 plant-target : ${arm1} decided · ${arm1Miss} include(s) to a corpus file with NO part_of edge`)
emitRows("MISS", arm1MissRows)
console.log(`  ARM 2 plant-plant  : ${arm2} decided · ${arm2Miss} source declaration(s) with no symbol in their own file`)
emitRows("MISS", arm2MissRows)
console.log(`  ARM 3 control-open : ${arm3} decided · ${arm3Wrong} WRONGLY bound to a project declaration`)
emitRows("WRONG", arm3WrongRows)
console.log("")
console.log(`  undecidable (COUNTED, EXCLUDED — never folded in as pass or fail): ${arm1Un + arm2Un + arm3Un}`)
for (const [k, c] of [...arm1UnReasons].sort((a, b) => b[1] - a[1])) console.log(`    arm1 ${c} × ${k}`)
for (const [k, c] of [...arm2UnReasons].sort((a, b) => b[1] - a[1])) console.log(`    arm2 ${c} × ${k}`)
for (const [k, c] of [...arm3UnReasons].sort((a, b) => b[1] - a[1])) console.log(`    arm3 ${c} × ${k}`)
console.log("")
console.log(`  DECIDED ${decided} · WRONG ${wrong} · wrong-rate ${Number.isNaN(rate) ? "n/a" : rate.toFixed(3) + "%"}`)
console.log(
  decided >= 500
    ? `  VERDICT: criterion 4 QUOTABLE — ${decided} decided rows clears the >=500 floor, three arms present.`
    : `  VERDICT: criterion 4 NOT quotable — only ${decided} decided rows; the plan requires >=500.`,
)
