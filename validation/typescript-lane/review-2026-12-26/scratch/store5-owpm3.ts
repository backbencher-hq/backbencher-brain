// Measure: with lib-interface HERITAGE (HTMLElement extends Element extends Node extends
// EventTarget), how many of the 202 owner-without-provable-member rows become lib-member
// decidable? Also confirm the external-owner class.
import Database from "better-sqlite3"
import * as fs from "node:fs"
import * as path from "node:path"

const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const libDir = "node_modules/typescript/lib"

// --- parse interfaces + heritage from lib files (string ops only) ---
const ownMembers = new Map<string, Set<string>>()
const heritage = new Map<string, Set<string>>()
const INTF_NAMES = new Set<string>()
function parseLib(text: string): void {
  const re = /^interface ([A-Za-z_$][A-Za-z0-9_$]*)(?:<[^>]*>)?\s*(?:extends ([^{]+?))?\s*\{/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const name = m[1]!
    INTF_NAMES.add(name)
    if (m[2]) {
      const bases = m[2].split(",").map((s) => s.trim().replace(/<.*$/, "").trim()).filter((s) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s))
      if (!heritage.has(name)) heritage.set(name, new Set())
      for (const b of bases) heritage.get(name)!.add(b)
    }
    // body scan
    let depth = 0
    let seg = ""
    let i = m.index + m[0].length - 1
    for (; i < text.length; i++) {
      const ch = text[i]!
      if (ch === "{") { depth++; if (depth === 1) { seg = ""; continue } }
      if (ch === "}") { depth--; if (depth === 0) break }
      if (depth === 1) seg += ch
    }
    let body = ""
    for (let k = 0; k < seg.length; k++) {
      if (seg[k] === "/" && seg[k + 1] === "*") { const c = seg.indexOf("*/", k + 2); if (c < 0) break; body += " "; k = c + 1; continue }
      if (seg[k] === "/" && seg[k + 1] === "/") { const n = seg.indexOf("\n", k + 2); if (n < 0) break; k = n; continue }
      body += seg[k]
    }
    let d2 = 0
    let idx = 0
    if (!ownMembers.has(name)) ownMembers.set(name, new Set())
    const set = ownMembers.get(name)!
    while (idx < body.length) {
      const ch = body[idx]!
      if (ch === "{") { d2++; idx++; continue }
      if (ch === "}") { d2--; idx++; continue }
      const isStart = (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_" || ch === "$"
      if (d2 === 0 && isStart) {
        let j = idx
        while (j < body.length) {
          const cj = body[j]!
          const ok = (cj >= "a" && cj <= "z") || (cj >= "A" && cj <= "Z") || (cj >= "0" && cj <= "9") || cj === "_" || cj === "$"
          if (!ok) break
          j++
        }
        const id = body.slice(idx, j)
        if (body[j] === "(" || (body[j] === "?" && body[j + 1] === "(")) set.add(id)
        idx = j
        continue
      }
      idx++
    }
    re.lastIndex = i
  }
}
for (const f of fs.readdirSync(libDir)) if (f.startsWith("lib.") && f.endsWith(".d.ts")) parseLib(fs.readFileSync(path.join(libDir, f), "utf8"))
console.log("lib interfaces:", INTF_NAMES.size, "with heritage:", heritage.size)

// transitive member closure per interface (memoized)
const closureCache = new Map<string, Set<string>>()
const visiting = new Set<string>()
function membersOf(intf: string): Set<string> {
  const hit = closureCache.get(intf)
  if (hit) return hit
  const out = new Set<string>(ownMembers.get(intf) ?? [])
  if (visiting.has(intf)) return out
  visiting.add(intf)
  for (const b of heritage.get(intf) ?? []) {
    if (!INTF_NAMES.has(b)) continue
    for (const m of membersOf(b)) out.add(m)
  }
  visiting.delete(intf)
  closureCache.set(intf, out)
  return out
}
console.log("HTMLElement has contains:", membersOf("HTMLElement").has("contains"), "| Node appendChild:", membersOf("HTMLElement").has("appendChild"), "| Element getBoundingClientRect:", membersOf("Element").has("getBoundingClientRect"))

// --- the rows ---
const rows = db.prepare(`
  SELECT r.id, r.target_external leaf, r.metadata md, sf.relative_path f
    FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy')='withdrawn-owner-without-provable-member'
`).all(pid) as any[]
const extImports = new Map<string, Set<string>>()
for (const r of db.prepare(`SELECT source_external src, target_external tgt FROM brain_relationship WHERE project_id=? AND relationship_type='imports' AND json_extract(metadata,'$.isExternalTarget')=1`).all(pid) as any[]) {
  if (!r.src) continue
  if (!extImports.has(r.src)) extImports.set(r.src, new Set())
  extImports.get(r.src)!.add(String(r.tgt).split(":").pop())
}
let libOwner = 0, extOwner = 0, other = 0
const libS: string[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const owner = String(md.owner ?? "")
  const leaf = String(r.leaf ?? "")
  if (extImports.get(r.f)?.has(owner)) { extOwner++; continue }
  if (INTF_NAMES.has(owner) && membersOf(owner).has(leaf)) {
    libOwner++
    if (libS.length < 12) libS.push(`${owner}.${leaf} @ ${r.f}`)
    continue
  }
  other++
}
console.log("rows:", rows.length, "| lib-interface owner+member:", libOwner, "| external-import owner:", extOwner, "| other:", other)
console.log(JSON.stringify(libS, null, 1))
db.close()
