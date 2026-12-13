// Classify the AMBIGUOUS bucket: a target name declared in several files. Is that a real ambiguity the
// resolver must refuse (a named disposition), or a tie the importer can break (fixable)?
//
// The distinction is the whole point: `ambiguous` in a P1 census is a CAUSE, not a bucket to shrug at.
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2]!
const limit = Number(process.argv[3] ?? 200)
const ext = new RegExp(process.argv[4] ?? "\\.lua$")
const files: string[] = []
function walk(d: string) {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    if (files.length >= limit) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (ext.test(e.name)) files.push(p)
  }
}
walk(root)

const byName = new Map<string, Set<string>>()
const byFile = new Map<string, Set<string>>()
const relsPerFile = new Map<string, any[]>()
for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { continue }
  relsPerFile.set(f, out?.relationships ?? [])
  const names = new Set<string>()
  for (const s of out?.symbols ?? []) {
    const n = String(s.name ?? "")
    if (!n) continue
    names.add(n)
    const set = byName.get(n) ?? new Set<string>()
    set.add(f)
    byName.set(n, set)
  }
  byFile.set(f, names)
}

// For every ambiguous target, ask: does the importing file ITSELF name one of the candidate files
// (via an `imports` edge to it)?  If yes, the tie is breakable and the row is FIXABLE, not ambiguous.
let ambiguousRows = 0
let tieBreakable = 0
let genuinelyOpen = 0
const openSample: string[] = []
for (const [f, rels] of relsPerFile) {
  const local = byFile.get(f) ?? new Set<string>()
  // the files this one DEPENDS on by an import edge
  const imported = new Set<string>()
  for (const r of rels) {
    if (String(r.type) === "imports") {
      const t = String(r.target ?? "")
      const stem = t.replace(/\.[A-Za-z0-9]+$/, "").split("/").pop()
      if (stem) imported.add(stem)
    }
  }
  for (const r of rels) {
    const t = String(r.target ?? "")
    if (!t || /[\s[\]{}()"']/.test(t)) continue
    const leaf = t.includes(".") ? t.slice(t.lastIndexOf(".") + 1) : t
    if (local.has(leaf) || local.has(t)) continue
    const cands = byName.get(leaf) ?? byName.get(t)
    if (!cands || cands.size <= 1) continue
    ambiguousRows++
    // breakable when exactly ONE candidate file is one this file imports
    const hits = [...cands].filter((c) => {
      const stem = path.basename(c).replace(/\.[A-Za-z0-9]+$/, "")
      return imported.has(stem)
    })
    if (hits.length === 1) tieBreakable++
    else {
      genuinelyOpen++
      if (openSample.length < 8) openSample.push(`${path.basename(f)} ${r.type} -> ${t} (${cands.size} candidates)`)
    }
  }
}
console.log(`ambiguous rows ${ambiguousRows}`)
console.log(`  tie-breakable by the file's own imports  ${tieBreakable}  ${((tieBreakable / ambiguousRows) * 100).toFixed(1)}%`)
console.log(`  genuinely open (same-file scope needed)  ${genuinelyOpen}  ${((genuinelyOpen / ambiguousRows) * 100).toFixed(1)}%`)
console.log(`  sample of genuinely open:`)
for (const s of openSample) console.log(`    ${s}`)
