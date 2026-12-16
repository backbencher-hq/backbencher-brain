// Criterion 3 — probe the census's `unexplained` bucket (rows the analyzer marked with NO
// resolver discriminator the census reads).
//
// Usage: npx tsx validation/second-lanes/julia/c3-unexplained-probe.ts <brain.db> <corpusRoot>
//
// This is an investigative probe, NOT the census. It reads ONLY committed evidence:
//   - store metadata, brain_symbol (name/line_start/line_end), brain_file.relative_path
//   - source text of the corpus at <corpusRoot>/<relative_path> (the same root the store
//     was indexed from, recorded in brain_file.path as an absolute prefix)
//
// It re-derives the census's `unexplained` population by the SAME first-match rule the census
// uses (bounded below), then splits it by the metadata keys the analyzer actually wrote and
// the source shape at the row's line. Every bucket is counted; nothing is dropped.
import Database from "better-sqlite3"
import fs from "node:fs"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"

const dbPath = process.argv[2]
const corpusRoot = process.argv[3]
if (!dbPath || !corpusRoot) {
  console.error("usage: c3-unexplained-probe.ts <brain.db> <corpusRoot>")
  process.exit(2)
}
const db = new Database(dbPath, { readonly: true, fileMustExist: true })
const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")
const L = "julia"
const MARK = ":rel:file:"
function pathFromId(id: string): string | null {
  const at = id.indexOf(MARK)
  if (at < 0) return null
  const rest = id.slice(at + MARK.length)
  const c = rest.indexOf(":")
  return c > 0 ? rest.slice(0, c) : null
}
const langPaths = new Set(
  (db.prepare(`SELECT relative_path p FROM brain_file WHERE language = ?`).all(L) as any[]).map((r) => String(r.p)),
)
const symRows = db
  .prepare(
    `SELECT r.relationship_type kind, r.target_external tgt, r.metadata md, r.line_number ln,
            f.relative_path p, s.name sn, s.line_start ls, s.line_end le
     FROM brain_relationship r
     JOIN brain_symbol s ON s.id = r.source_symbol_id
     JOIN brain_file f ON f.id = s.file_id
     WHERE f.language = ? AND r.target_symbol_id IS NULL AND ${GAPS}`,
  )
  .all(L) as any[]
const fileRows = (
  db
    .prepare(
      `SELECT r.id, r.relationship_type kind, r.target_external tgt, r.metadata md, r.line_number ln
       FROM brain_relationship r
       WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL AND ${GAPS}`,
    )
    .all() as any[]
).filter((r) => {
  const p = pathFromId(r.id)
  return p != null && langPaths.has(p)
})

function isUnexplained(md: any, kind: string): boolean {
  if (md?.localBinding === true || md?.localBinding === 1) return false
  if (md?.isForeignCall === true || md?.ffi === 1 || typeof md?.foreignSymbol === "string") return false
  if (md?.isMacroCall === true) return false
  if (md?.isWhereBound === true) return false
  if (md?.isFieldRead === true || md?.isOperatorMember === true) return false
  if (md?.isExternal === true) return false
  if (md?.isJuliaInclude === true || typeof md?.partPath === "string") return false
  if (md?.isImport === true || md?.importForm !== undefined) return false
  if (kind === "contains" || kind === "extends" || kind === "part_of") return false
  return true
}

const rows = [
  ...symRows.map((r) => ({ ...r, pop: "sym", p: r.p })),
  ...fileRows.map((r) => {
    const m = /:([a-z_]+):(\d+)$/.exec(String(r.id))
    return { ...r, pop: "file", p: pathFromId(r.id), ln: r.ln ?? (m ? Number(m[2]) : null) }
  }),
].filter((r) => {
  let md: any = {}
  try {
    md = JSON.parse(r.md || "{}")
  } catch {}
  return isUnexplained(md, r.kind)
})

const fileCache = new Map<string, string[]>()
function lines(p: string): string[] {
  let l = fileCache.get(p)
  if (!l) {
    try {
      l = fs.readFileSync(corpusRoot + "/" + p, "utf8").split(/\r?\n/)
    } catch {
      l = []
    }
    fileCache.set(p, l)
  }
  return l!
}

// Base/stdlib export vocabulary read from the store's own exports rows (the same rule
// p1-absent-classes.ts used, but against the store instead of re-parsing the corpus).
const expRows = db
  .prepare(`SELECT r.id, r.target_external tgt, r.source_symbol_id sid FROM brain_relationship r WHERE r.relationship_type = 'exports'`)
  .all() as any[]
const symPath = new Map(
  (
    db
      .prepare(`SELECT s.id sid, f.relative_path p FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id`)
      .all() as any[]
  ).map((r) => [r.sid, r.p]),
)
const vocab = new Set<string>()
for (const r of expRows) {
  const p = r.sid != null ? symPath.get(r.sid) : pathFromId(String(r.id))
  if (p && /^(julia\/)?(base|stdlib|Compiler|JuliaLowering|JuliaSyntax)\//.test(String(p))) {
    if (r.tgt) {
      const t = String(r.tgt)
      vocab.add(t)
      vocab.add(t.split(".").pop()!)
    }
  }
}

const SHAPE_KEYS = [
  "isTypeReference",
  "isQualifiedReference",
  "exportForm",
  "declaresNothing",
  "isBroadcastCall",
  "isOperatorApplication",
  "spelling",
  "decoratorName",
  "decoratedKind",
  "isMacroDecorator",
]

const byShape: Record<string, number> = {}
const shapeSamples: Record<string, string[]> = {}
const byShapeKind: Record<string, number> = {}
for (const r of rows) {
  let md: any = {}
  try {
    md = JSON.parse(r.md || "{}")
  } catch {}
  const keys = SHAPE_KEYS.filter((k) => md[k] !== undefined)
  const label = `${r.pop}|${r.kind}|${keys.length ? keys.join(",") : "<no-shape-key>"}`
  byShape[label] = (byShape[label] || 0) + 1
  byShapeKind[`${r.kind}`] = (byShapeKind[`${r.kind}`] || 0) + 1
  const s = (shapeSamples[label] ??= [])
  if (s.length < 6) s.push(`${r.tgt} @ ${r.p}:${r.ln}`)
}

// Source-line evidence for the plain-call bucket: does the line (or the enclosing symbol's
// span) spell the target as a binding assignment, a for-loop variable, a let variable?
function srcEvidence(r: any, leaf: string): string {
  const fl = lines(r.p)
  const srcLine = (fl[(r.ln || 0) - 1] ?? "").trim()
  const esc = leaf.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const assign = new RegExp(`(^|[^A-Za-z0-9_.])${esc}\\s*(::[^=]+)?=([^=]|$)`)
  const forRe = new RegExp(`\\bfor\\s+[^\\n]*\\b${esc}\\b`)
  const letRe = new RegExp(`\\blet\\s+[^\\n]*\\b${esc}\\b`)
  if (assign.test(srcLine) || forRe.test(srcLine) || letRe.test(srcLine)) return "src-line-binding"
  if (r.ls && r.le) {
    for (let i = r.ls - 1; i < r.le && i < fl.length; i++) {
      const L = fl[i] ?? ""
      if (assign.test(L) || forRe.test(L) || letRe.test(L)) return "enclosing-symbol-binding"
    }
  }
  return "no-binding-in-symbol-span"
}

console.log(`== julia unexplained probe`)
console.log(`  population (re-derived under the census rule): ${rows.length}`)
for (const [k, v] of Object.entries(byShapeKind).sort((a, b) => b[1] - a[1])) console.log(`    kind ${k.padEnd(12)} ${v}`)
console.log("\n  by (population | kind | metadata shape keys):")
for (const [k, v] of Object.entries(byShape).sort((a, b) => b[1] - a[1])) {
  console.log(`    ${String(v).padStart(6)}  ${k}`)
  for (const s of shapeSamples[k] ?? []) console.log(`             e.g. ${s}`)
}
console.log(`\n  base/stdlib export vocabulary read from store: ${vocab.size} names`)

// plain calls = calls rows with no shape-specific discriminator
const plain = rows.filter((r) => {
  let md: any = {}
  try {
    md = JSON.parse(r.md || "{}")
  } catch {}
  return r.kind === "calls" && !md.isBroadcastCall
})
console.log(`\n  plain calls: ${plain.length} (qualified ${plain.filter((r) => String(r.tgt).includes(".")).length}, bare ${plain.filter((r) => !String(r.tgt).includes(".")).length})`)
const callBuckets: Record<string, number> = {}
const callSamples: Record<string, string[]> = {}
for (const r of plain) {
  const tgt = String(r.tgt)
  const leaf = tgt.includes(".") ? tgt.slice(tgt.lastIndexOf(".") + 1) : tgt
  let md: any = {}
  try {
    md = JSON.parse(r.md || "{}")
  } catch {}
  const ev = srcEvidence(r, leaf)
  let b: string
  if (ev !== "no-binding-in-symbol-span") b = `call-${ev}`
  else if (tgt.includes(".")) b = "call-qualified-elsewhere"
  else if (vocab.has(tgt)) b = "call-base-export-vocab"
  else b = "call-unclassified"
  callBuckets[b] = (callBuckets[b] || 0) + 1
  const s = (callSamples[b] ??= [])
  if (s.length < 10) s.push(`${tgt} @ ${r.p}:${r.ln} :: ${(lines(r.p)[(r.ln || 0) - 1] ?? "").trim().slice(0, 110)}`)
}
console.log("  plain-call buckets:")
for (const [k, v] of Object.entries(callBuckets).sort((a, b) => b[1] - a[1])) {
  console.log(`    ${String(v).padStart(6)}  ${k}`)
  for (const s of callSamples[k] ?? []) console.log(`             e.g. ${s}`)
}
db.close()
