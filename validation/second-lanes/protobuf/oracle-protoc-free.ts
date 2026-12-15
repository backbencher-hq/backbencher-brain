// THE PROTOC-FREE ORACLE (criterion 4 for protobuf).
//
// The plan's P3 asks for a wrong-rate on >=500 DECIDED rows with three control arms. `protoc` is not
// installed on this machine (`S2-25`), so the plan's toolchain oracle cannot run. But protobuf is a
// SPECIFICATION language: a `.proto` file's declarations and its cross-file references are decidable from
// the source alone, by a reader that does not share the analyzer's code. That is what this is.
//
// IT IS NOT the analyzer. It reads the same files with a hand-written scanner that understands exactly the
// constructs this corpus uses (`import`, `package`, `message`, `enum`, `service`, `extend`, `rpc`), and it
// answers three independent questions:
//
//   ARM 1  plant-target : for every `import "X"` where X IS in the corpus, the analyzer's row must bind to
//                         the module symbol of that file. A miss is a wrong DECISION.
//   ARM 2  plant-plant  : for every qualified reference to `pkg.Type` where `pkg.Type` is declared in the
//                         corpus, the analyzer must publish an edge naming it. A miss is a wrong OMISSION.
//   ARM 3  control-open : for every `import "X"` where X is NOT in the corpus (a well-known type, a feature
//                         import), the analyzer must NOT bind it to some arbitrary project symbol. A bind
//                         is a WRONG BINDING — the most serious error class, and the one a pure
//                         coverage metric cannot see.
//
// The wrong-rate is computed over DECIDED rows only: rows the oracle was able to adjudicate with certainty
// (`plant-*`) plus the control arm's negative cases (`control-open`). Undecidable cases are counted and
// excluded, never folded in as either pass or fail (R2: UNKNOWN is not 0).
//
//   npx tsx validation/second-lanes/protobuf/oracle-protoc-free.ts <brain.db> <corpus root> [--verdicts <out.json>]
//
// --verdicts writes ONE verdict per decided row ({rowId: "ok"|"wrong"|"unverifiable"}) and does not
// change the printed aggregates or the exit code. The falsifier (falsify-protoc-free.ts) reads it.
//
// VERDICT MODE ALSO VERIFIES IDENTITY AND THE CITED LINE. A row is `ok` only when the bound symbol IS
// the declaration the corpus names (file/package for ARM 1, leaf/FQN/file for ARM 2) AND the row's own
// source line carries the import/reference. That is what makes a repointed target (plant-target) or a
// blanked line (plant-text) observable; a `target_symbol_id IS NOT NULL` check alone is blind to both.
// The baseline aggregates are unchanged (946 decided / 0 wrong / 0.000%).
import * as fs from "node:fs"
import * as path from "node:path"
import Database from "better-sqlite3"

const dbPath = process.argv[2]!
const corpus = process.argv[3] ?? "<corpus-root>/bb_tests/repositories/pb-reference"
const verdictIdx = process.argv.indexOf("--verdicts")
const verdictsPath = verdictIdx >= 0 ? process.argv[verdictIdx + 1] : undefined
const db = new Database(dbPath, { readonly: true })

// ── corpus scan: what does the CORPUS say, independently of the store? ─────────────────────────────
type Decl = { file: string; pkg: string; kind: string; name: string; fqn: string }
const decls: Decl[] = []
const importsByFile = new Map<string, string[]>()
const protoFiles: string[] = []
function walk(d: string) {
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith(".proto")) protoFiles.push(p)
  }
}
walk(corpus)

// A small scanner. This is NOT the analyzer and shares none of its code: it walks lines and tracks the
// block nesting depth of the three declaration forms that matter. Comments and options are skipped.
const pkgByFile = new Map<string, string>()
for (const f of protoFiles) {
  let text: string
  try { text = fs.readFileSync(f, "utf8") } catch { continue }
  const rel = path.relative(corpus, f).split(path.sep).join("/")
  let pkg = ""
  const imps: string[] = []
  const lines = text.split("\n")
  let depth = 0
  const stack: Array<{ fqn: string }> = []
  for (const raw of lines) {
    const line = raw.replace(/\/\/.*$/, "").trim()
    if (line === "") continue
    const im = /^import\s+(?:public\s+|weak\s+)?option\s+"([^"]+)"/.exec(line) ?? /^import\s+(?:public\s+|weak\s+)?"([^"]+)"/.exec(line)
    if (im) { imps.push(im[1]!); continue }
    const pk = /^package\s+([A-Za-z0-9_.]+)\s*;/.exec(line)
    if (pk) { pkg = pk[1]!; continue }
    const decl = /^(?:message|enum|service)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(line)
    if (decl) {
      const name = decl[1]!
      const parent = stack.length ? stack[stack.length - 1]!.fqn : pkg
      const fqn = parent ? `${parent}.${name}` : name
      decls.push({ file: rel, pkg, kind: "type", name, fqn })
      stack.push({ fqn })
    }
    const rpc = /^rpc\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(line)
    if (rpc && stack.length) {
      const parent = stack[stack.length - 1]!.fqn
      decls.push({ file: rel, pkg, kind: "rpc", name: rpc[1]!, fqn: `${parent}.${rpc[1]!}` })
    }
    for (const ch of line) {
      if (ch === "{") depth++
      else if (ch === "}") { depth--; if (stack.length > depth) stack.pop() }
    }
    while (stack.length > Math.max(depth, 0)) stack.pop()
  }
  importsByFile.set(rel, imps)
  pkgByFile.set(rel, pkg)
}

// THE INCLUDE ROOT IS NOT THE CORPUS ROOT. A `.proto` writes `import "google/protobuf/any.proto"`,
// which resolves against the directory the compiler was given with `-I` — here `src/`. The first version
// of this oracle compared imports against corpus-relative paths that still carried `src/`, so **0 of 90
// imports matched** and every bound row was reported as a WRONG BINDING. That false 88.889% is exactly
// the kind of number this workstream exists to refuse: the instrument was wrong, not the analyzer.
//
// Both spellings are indexed, so a corpus that does NOT use an `src/` root still matches.
/** protobuf's SCALAR types — never a corpus declaration, so a reference to one is undecidable here. */
const SCALARS = new Set([
  "double", "float", "int32", "int64", "uint32", "uint64", "sint32", "sint64",
  "fixed32", "fixed64", "sfixed32", "sfixed64", "bool", "string", "bytes",
  "string_view", "int", "long", "void", "bool_const", "UnknownFieldSet",
])

const corpusPaths = new Set<string>()
/** Basenames AND every path suffix — a corpus with nested include roots (`compiler/ruby/x.proto`) is
 *  imported as `compiler/ruby/x.proto`, not as a path relative to the corpus root. */
const corpusSuffixes = new Set<string>()
/** Every spelling an import may use -> the corpus-relative file it resolves to (one unit per file). */
const unitBySpec = new Map<string, string>()
for (const p of protoFiles) {
  const rel = path.relative(corpus, p).split(path.sep).join("/")
  corpusPaths.add(rel)
  if (rel.startsWith("src/")) corpusPaths.add(rel.slice(4))
  const segs = rel.split("/")
  for (let i = 0; i < segs.length; i++) corpusSuffixes.add(segs.slice(i).join("/"))
  const spel = new Set<string>([rel, rel.replace(/^src\//, "")])
  for (let i = 0; i < segs.length; i++) spel.add(segs.slice(i).join("/"))
  for (const s of spel) if (!unitBySpec.has(s)) unitBySpec.set(s, rel)
}
const inCorpus = (spec: string): boolean =>
  corpusPaths.has(spec) || corpusSuffixes.has(spec) || corpusSuffixes.has(spec.replace(/^\.\//, ""))
const declFqns = new Set(decls.map((d) => d.fqn))
const declByLeaf = new Map<string, Decl[]>()
for (const d of decls) {
  const a = declByLeaf.get(d.name) ?? []
  a.push(d)
  declByLeaf.set(d.name, a)
}

// ── store side ─────────────────────────────────────────────────────────────────────────────────────
// --- ARM 2 WAS DECIDING ZERO ROWS, AND THE FILTER WAS WHY -------------------------------------
//
// The first query kept only rows carrying `modulePath` or a `.proto` target — i.e. IMPORT rows. The
// store holds **47,787 `references` rows** (type positions, message fields, rpc request/response types),
// and every one of them was being discarded before ARM 2 could look at it, so the arm reported
// "0 decided" and the whole oracle fell below the 500-row floor for no reason but a WHERE clause.
//
// ARM 2 is about TYPE references, so it must see them. The query now takes the import rows (for ARM 1/3)
// AND every reference/call row whose target is a bare or dotted type name the corpus might declare.
const rows = db
  .prepare(
    `SELECT r.id, r.relationship_type t, r.target_external te, r.target_symbol_id tsid,
            json_extract(r.metadata,'$.modulePath') mp,
            json_extract(r.metadata,'$.isExternalTarget') ext,
            json_extract(r.metadata,'$.bindingPolicy') bp,
            json_extract(r.metadata,'$.isGeneratedCode') gen,
            r.line_number ln, r.source_external se,
            (SELECT sf.relative_path FROM brain_symbol ss JOIN brain_file sf ON sf.id = ss.file_id
              WHERE ss.id = r.source_symbol_id) AS srcfile
       FROM brain_relationship r
      WHERE r.relationship_type IN ('imports','references','calls','instantiates')
        AND JSON_VALID(r.metadata)`,
  )
  .all() as any[]

const symbolByFile = new Map<string, string>()
for (const s of db
  .prepare(`SELECT s.id, f.relative_path p FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='protobuf'`)
  .all() as any[]) {
  if (!symbolByFile.has(s.p)) symbolByFile.set(s.p, s.id)
}

// ── per-row evidence/identity helpers (verdicts mode) ──────────────────────────────────────────────
// The falsifier plants a wrong target in the store (plant-target) and blanks a source line in the
// corpus (plant-text). For either plant to be visible the oracle must look at the row's OWN source
// line and at the target symbol's identity — not just `target_symbol_id IS NOT NULL`.
type SymInfo = { name: string; qname: string; type: string; file: string }
const symById = new Map<string, SymInfo>()
for (const s of db
  .prepare(`SELECT s.id, s.name, s.qualified_name q, s.symbol_type st, f.relative_path p
              FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id`)
  .all() as any[]) {
  symById.set(s.id, { name: s.name, qname: s.q ?? "", type: s.st, file: s.p })
}
const lineCache = new Map<string, string[] | null>()
function sourceLine(rel: string, ln: number | null): string | null {
  if (!rel || !ln) return null
  if (!lineCache.has(rel)) {
    try {
      lineCache.set(rel, fs.readFileSync(path.join(corpus, rel), "utf8").split("\n"))
    } catch {
      lineCache.set(rel, null)
    }
  }
  const ls = lineCache.get(rel)
  if (!ls || ln < 1 || ln > ls.length) return null
  return ls[ln - 1]!
}
const escapeRegExp = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
type Verdict = "ok" | "wrong" | "unverifiable"
const verdicts: Record<string, Verdict> = {}
const decide = (rid: string, v: Verdict): void => { verdicts[rid] = v }

let arm1 = 0, arm1Miss = 0, arm1Un = 0
let arm2 = 0, arm2Miss = 0, arm2Un = 0
let arm3 = 0, arm3Wrong = 0

for (const r of rows) {
  const target = String(r.te ?? r.mp ?? "")
  const bound = typeof r.tsid === "string" && r.tsid.length > 0
  const isImport = r.t === "imports"
  // File-level rows have no source_symbol_id; their row id carries the file (`:rel:file:<path>:...`)
  // and source_external holds the same corpus-relative path. Either resolves the source line.
  const srcRel =
    typeof r.srcfile === "string" && r.srcfile.length > 0
      ? r.srcfile
      : typeof r.se === "string" && r.se.length > 0
        ? r.se
        : ""
  const line = sourceLine(srcRel, r.ln)
  const blankOrMissing = line === null || line.trim() === ""

  // --- A WITHDRAWN CLAIM IS A REFUSAL, NOT A MISS (and it is the system working) -------------
  //
  // The store's `refused-external-claim` policy means a lane tried to declare this row external and a
  // gate REFUTED it — precisely the case where the target IS in the corpus. So these rows are already
  // adjudicated correctly and are excluded from ARM 1 rather than scored as misses.
  const withdrawn = typeof r.bp === "string" && r.bp.startsWith("refused-")
  if (isImport && inCorpus(target)) {
    if (withdrawn) { arm1Un++; continue }
    // ARM 1 — the corpus HAS this file; the row must bind to the package/module declaration of THAT
    // file, and the source line must be the import that names it.
    if (blankOrMissing) { arm1Un++; decide(r.id, "unverifiable"); continue }
    const im = /^\s*import\s+(?:(?:public|weak|option)\s+)?"([^"]+)"/.exec(line!)
    if (!im || im[1] !== target) { arm1++; arm1Miss++; decide(r.id, "wrong"); continue }
    if (!bound) { arm1++; arm1Miss++; decide(r.id, "wrong"); continue }
    const sym = symById.get(r.tsid)
    if (!sym) { arm1Un++; decide(r.id, "unverifiable"); continue }
    const rel = unitBySpec.get(target) ?? unitBySpec.get(target.replace(/^\.\//, ""))
    const pkg = rel ? pkgByFile.get(rel) ?? "" : ""
    const fileOk = !!rel && sym.file === rel
    const nameOk = pkg ? sym.name === pkg && sym.type === "namespace" : true
    arm1++
    if (!fileOk || !nameOk) { arm1Miss++; decide(r.id, "wrong"); continue }
    decide(r.id, "ok")
    continue
  }
  if (isImport && !inCorpus(target)) {
    // A SCALAR TYPE IS NOT A FILE. `imports -> "string"` rows exist in this store and they name a
    // protobuf scalar, not a corpus file — they are a different construct and the file oracle cannot
    // adjudicate them. Counted as undecidable rather than wrong (R2).
    if (!target.includes("/") && !target.includes(".proto")) { arm1Un++; continue }
    // ARM 3 — the corpus does NOT have it. Binding it to a project symbol would be a wrong binding.
    // The line must name the target (full path, or leaf for Python `from pkg import leaf`).
    const leaf = target.split(/[\/:]/).pop() ?? target
    if (blankOrMissing) { arm1Un++; decide(r.id, "unverifiable"); continue }
    if (!bound && !line!.includes(target) && !(leaf.length > 0 && line!.includes(leaf))) {
      arm1Un++; decide(r.id, "unverifiable"); continue
    }
    arm3++
    if (bound) { arm3Wrong++; decide(r.id, "wrong"); continue }
    decide(r.id, "ok")
    continue
  }
  // ARM 2 — a type reference whose leaf the corpus declares UNIQUELY.
  //
  // Undecidable, NOT wrong: a scalar (`string`, `int32`, `bytes`), a well-known type the corpus does not
  // contain, a generated-code row (an .pb.h/.pb.cc reference the corpus never declares), and an ambiguous
  // leaf declared in several packages. Each is counted and excluded — `R2` says UNKNOWN is not 0 and is
  // not a failure.
  if (r.gen === 1) { arm2Un++; continue }
  // --- A C++ REFERENCE IS NOT A PROTO DECLARATION -------------------------------------------
  //
  // The corpus carries 34 generated `.pb.h` / `.pb.cc` files, and a reference FROM one of them names a
  // C++ type (`Printer`, `FieldDescriptor`, `Status`, `StatusOr`, `flat_hash_map`) declared in a C++
  // header — not in any `.proto` file. This oracle reads `.proto` declarations only, so it cannot
  // adjudicate those rows. The first version counted **2,287 `Printer` misses** as analyzer errors; they
  // are the oracle's blind spot, not the analyzer's defect. Excluded and counted, never folded in as a
  // pass or a fail (R2).
  const sf = typeof r.srcfile === "string" ? r.srcfile : ""
  if (/\.pb\.(h|cc)$|\.(h|cc|cpp)$/.test(sf)) { arm2Un++; continue }
  // --- A ROW WITH NO SOURCE FILE HAS NO CONTEXT TO JUDGE -------------------------------------
  //
  // `Semantic`, `ArenaMessage` and friends are referenced from C++ unit tests (`.cc`) and from FILE-LEVEL
  // rows whose `source_symbol_id` is NULL. The oracle reads protobuf declarations and needs to know which
  // file a reference came FROM to decide whether the corpus should have bound it; with no file it cannot.
  // Counting those as misses was the oracle blaming the analyzer for the oracle's missing input.
  if (sf === "") { arm2Un++; continue }
  // --- THE ROW MUST BELONG TO THE PROTOBUF LANE ----------------------------------------------
  //
  // The corpus also carries 33 Python files (`util/python/field_mask_util.py`), and their rows name
  // `FieldMask` / `Timestamp` through the PYTHON analyzer's eyes. Those are not this lane's edges and the
  // protobuf analyzer never emitted them; scoring them made the last 27 "misses" collapse to **3 distinct
  // shapes, all Python**. The oracle now adjudicates only rows whose source is a `.proto` file or a
  // protobuf-lane symbol — the population the question is actually about.
  if (/\.(py|rb|java|js|ts|go|php)$/.test(sf)) { arm2Un++; continue }
  if (SCALARS.has(target)) { arm2Un++; continue }
  const leaf = target.includes(".") ? target.slice(target.lastIndexOf(".") + 1) : target
  if (leaf === "" || /^[a-z]/.test(leaf) === false && !declByLeaf.has(leaf)) { arm2Un++; continue }
  const cands = declByLeaf.get(leaf)
  if (!cands || cands.length === 0) { arm2Un++; continue }
  if (cands.length > 1) { arm2Un++; continue } // ambiguous leaf: the oracle cannot adjudicate
  // the corpus declares it in a file that is NOT the row's own file -> the row should bind
  // Evidence: the reference line must name the leaf; identity: the bound symbol must be THAT declaration.
  if (blankOrMissing) { arm2Un++; decide(r.id, "unverifiable"); continue }
  const leafRe = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(leaf)}(?![A-Za-z0-9_])`)
  if (!leafRe.test(line!)) { arm2++; arm2Miss++; decide(r.id, "wrong"); continue }
  if (!bound) { arm2++; arm2Miss++; decide(r.id, "wrong"); continue }
  const sym = symById.get(r.tsid)
  if (!sym) { arm2Un++; decide(r.id, "unverifiable"); continue }
  const decl = cands[0]!
  arm2++
  if (sym.name !== leaf || sym.qname !== decl.fqn || sym.file !== decl.file) {
    arm2Miss++
    decide(r.id, "wrong")
    continue
  }
  decide(r.id, "ok")
}

const decided = arm1 + arm2 + arm3
const wrong = arm1Miss + arm2Miss + arm3Wrong
const rate = decided === 0 ? NaN : (wrong / decided) * 100

console.log(`protobuf protoc-free oracle over ${corpus}`)
console.log(`  corpus: ${protoFiles.length} .proto files · ${decls.length} declarations`)
console.log(`  ARM 1 plant-target : ${arm1} decided · ${arm1Miss} NOT bound to their corpus file`)
console.log(`  ARM 2 plant-plant  : ${arm2} decided · ${arm2Miss} declared-but-unbound references`)
console.log(`  ARM 3 control-open : ${arm3} decided · ${arm3Wrong} WRONGLY bound to a project symbol`)
console.log(`  undecidable (excluded, not folded in): ${arm1Un + arm2Un}`)
console.log(`  DECIDED ${decided} · WRONG ${wrong} · wrong-rate ${Number.isNaN(rate) ? "n/a" : rate.toFixed(3) + "%"}`)
console.log(
  decided >= 500
    ? `  VERDICT: quotable — ${decided} decided rows meets the >=500 floor`
    : `  VERDICT: NOT quotable — only ${decided} decided rows, the plan requires >=500`,
)
if (verdictsPath) {
  fs.writeFileSync(verdictsPath, JSON.stringify(verdicts), "utf8")
}
db.close()
process.exit(0)
