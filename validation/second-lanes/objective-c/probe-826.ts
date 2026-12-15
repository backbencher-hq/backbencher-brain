#!/usr/bin/env bun
// ─────────────────────────────────────────────────────────────────────────────────────────────
// PROBE-826 — characterise the rows the denominator calls "unattributed" for objective-c.
//
// READ-ONLY. Usage:
//   npx tsx validation/second-lanes/objective-c/probe-826.ts <brain.db>
//
// What it does: replays the denominator's TWO attribution mechanisms side by side over the SAME
// file-level population, and reports the delta between them, per stored-vs-routed language.
// ─────────────────────────────────────────────────────────────────────────────────────────────
import Database from "better-sqlite3"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"

const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })

const FILE_LEVEL_MARK = ":rel:file:"
const KIND_LINE_TAIL = /:([a-z_]+):(\d+)(?::.*)?$/
function pathFromFileLevelId(id: string): string | null {
  const at = id.indexOf(FILE_LEVEL_MARK)
  if (at < 0) return null
  const rest = id.slice(at + FILE_LEVEL_MARK.length)
  const tail = KIND_LINE_TAIL.exec(rest)
  if (!tail) return null
  const before = rest.slice(0, tail.index)
  const c = before.indexOf(":")
  if (c <= 0) return null
  return before.slice(0, c)
}

type Row = { id: string; kind: string; tgt: string | null; md: string | null }
const fileRows = db
  .prepare(
    `SELECT r.id, r.relationship_type kind, r.target_symbol_id tgt, r.metadata md
     FROM brain_relationship r WHERE r.source_symbol_id IS NULL`
  )
  .all() as Row[]

// stored language of the file the row's id names (what the STORE holds), if it holds it at all
const storedLang = new Map<string, string>()
for (const f of db.prepare(`SELECT relative_path p, language l FROM brain_file`).all() as Array<{
  p: string
  l: string
}>) {
  storedLang.set(f.p, f.l)
}

const stored = new Map<string, number>()
const routed = new Map<string, number>()
const extOf = (p: string | null) => (p ?? "").match(/\.([A-Za-z0-9_]+)$/)?.[1]?.toLowerCase() ?? "<none>"
const byExt = new Map<string, { n: number; stored: Set<string>; routed: Set<string> }>()
const mismatched: Array<{ p: string; stored: string | null; routed: string | null }> = []

for (const r of fileRows) {
  const p = pathFromFileLevelId(r.id)
  const s = p ? (storedLang.get(p) ?? "<not-in-store>") : "<unparsed>"
  const t = (p ? detectLanguageFromPath(p) : null) ?? "<unrouted>"
  stored.set(s, (stored.get(s) ?? 0) + 1)
  routed.set(t, (routed.get(t) ?? 0) + 1)
  const e = extOf(p)
  const b = byExt.get(e) ?? { n: 0, stored: new Set<string>(), routed: new Set<string>() }
  b.n++
  b.stored.add(s)
  b.routed.add(t)
  byExt.set(e, b)
  if (s !== t && mismatched.length < 12) mismatched.push({ p: p ?? r.id, stored: s, routed: t })
}

const fmt = (m: Map<string, number>) =>
  [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${v}`).join("  ")

console.log(`file-level rows (source_symbol_id IS NULL): ${fileRows.length}`)
console.log(`by STORE-HELD language (brain_file.language) : ${fmt(stored)}`)
console.log(`by ROUTER language (detectLanguageFromPath)  : ${fmt(routed)}`)
console.log("")
console.log("BY EXTENSION  n  store-held -> routed")
for (const [e, v] of [...byExt.entries()].sort((a, b) => b[1].n - a[1].n)) {
  console.log(`  .${e.padEnd(8)} ${String(v.n).padStart(4)}  ${[...v.stored].join("+")} -> ${[...v.routed].join("+")}`)
}
console.log("")
console.log("SAMPLE store-vs-router disagreements:")
for (const m of mismatched) console.log(`  ${m.p}   store=${m.stored}  router=${m.routed}`)
db.close()
