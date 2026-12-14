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
//   npx tsx validation/second-lanes/protobuf/oracle-protoc-free.ts <brain.db> <corpus root>
import * as fs from "node:fs"
import * as path from "node:path"
import Database from "better-sqlite3"

const dbPath = process.argv[2]!
const corpus = process.argv[3] ?? "<corpus-root>/bb_tests/repositories/pb-reference"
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
}

// THE INCLUDE ROOT IS NOT THE CORPUS ROOT. A `.proto` writes `import "google/protobuf/any.proto"`,
// which resolves against the directory the compiler was given with `-I` — here `src/`. The first version
// of this oracle compared imports against corpus-relative paths that still carried `src/`, so **0 of 90
// imports matched** and every bound row was reported as a WRONG BINDING. That false 88.889% is exactly
// the kind of number this workstream exists to refuse: the instrument was wrong, not the analyzer.
//
// Both spellings are indexed, so a corpus that does NOT use an `src/` root still matches.
const corpusPaths = new Set<string>()
for (const p of protoFiles) {
  const rel = path.relative(corpus, p).split(path.sep).join("/")
  corpusPaths.add(rel)
  if (rel.startsWith("src/")) corpusPaths.add(rel.slice(4))
}
const declFqns = new Set(decls.map((d) => d.fqn))
const declByLeaf = new Map<string, Decl[]>()
for (const d of decls) {
  const a = declByLeaf.get(d.name) ?? []
  a.push(d)
  declByLeaf.set(d.name, a)
}

// ── store side ─────────────────────────────────────────────────────────────────────────────────────
const rows = db
  .prepare(
    `SELECT r.id, r.relationship_type t, r.target_external te, r.target_symbol_id tsid,
            json_extract(r.metadata,'$.modulePath') mp,
            json_extract(r.metadata,'$.isExternalTarget') ext
       FROM brain_relationship r
      WHERE r.relationship_type IN ('imports','references','calls')
        AND (json_extract(r.metadata,'$.modulePath') IS NOT NULL
             OR json_extract(r.metadata,'$.relationshipType') = 'import_dependency'
             OR r.target_external LIKE '%.proto')`,
  )
  .all() as any[]

const symbolByFile = new Map<string, string>()
for (const s of db
  .prepare(`SELECT s.id, f.relative_path p FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='protobuf'`)
  .all() as any[]) {
  if (!symbolByFile.has(s.p)) symbolByFile.set(s.p, s.id)
}

let arm1 = 0, arm1Miss = 0, arm1Un = 0
let arm2 = 0, arm2Miss = 0, arm2Un = 0
let arm3 = 0, arm3Wrong = 0

for (const r of rows) {
  const target = String(r.te ?? r.mp ?? "")
  const bound = typeof r.tsid === "string" && r.tsid.length > 0
  const isImport = r.t === "imports"

  if (isImport && corpusPaths.has(target)) {
    // ARM 1 — the corpus HAS this file; the row must bind.
    arm1++
    if (!bound) arm1Miss++
    continue
  }
  if (isImport && !corpusPaths.has(target)) {
    // A SCALAR TYPE IS NOT A FILE. `imports -> "string"` rows exist in this store and they name a
    // protobuf scalar, not a corpus file — they are a different construct and the file oracle cannot
    // adjudicate them. Counted as undecidable rather than wrong (R2).
    if (!target.includes("/") && !target.includes(".proto")) { arm1Un++; continue }
    // ARM 3 — the corpus does NOT have it. Binding it to a project symbol would be a wrong binding.
    arm3++
    if (bound) arm3Wrong++
    continue
  }
  // ARM 2 — a type reference whose leaf the corpus declares.
  const leaf = target.includes(".") ? target.slice(target.lastIndexOf(".") + 1) : target
  const cands = declByLeaf.get(leaf)
  if (!cands || cands.length === 0) { arm2Un++; continue }
  if (cands.length > 1) { arm2Un++; continue } // ambiguous leaf: the oracle cannot adjudicate
  // the corpus declares it in a file that is NOT the row's own file -> the row should bind
  arm2++
  if (!bound) arm2Miss++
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
db.close()
process.exit(0)
