// PROPER OWNER DERIVATION. For each uses row's receiver identifier decide, from the file itself:
//   PACKAGE  : the identifier is an import alias / package name -> NOT a class-like owner
//   TYPE     : the identifier is a local/param/receiver whose type the file states -> owner = that type
//   UNKNOWN  : everything else -> emit NOTHING (the contract: silence, never a guess)
import { parseFile } from "../../../src/ast/pool-worker"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
const root = path.join("<corpus-root>/bb_tests/repositories", "caddy")
const files: string[] = []
const walk = (d: string) => { let e; try { e = readdirSync(d,{withFileTypes:true}) } catch { return }
  for (const x of e) { const p = path.join(d,x.name)
    if (x.isDirectory()) { if (x.name==="testdata"||x.name==="vendor"||x.name.startsWith(".")) continue; walk(p) }
    else if (x.name.endsWith(".go")) files.push(p) } }
walk(root)
const census: Record<string, number> = {}
const ex: string[] = []
let total = 0, withOwner = 0
for (const f of files) {
  const src = readFileSync(f, "utf8")
  // package aliases: `import ( x "path" )` and `import "path"` (last segment)
  const pkgAliases = new Set<string>()
  for (const m of src.matchAll(/^\s*(?:([A-Za-z_]\w*)\s+)?"([^"]+)"/gm)) {
    if (m[1]) pkgAliases.add(m[1])
  }
  for (const m of src.matchAll(/\bimport\s+"([^"]+)"/g)) pkgAliases.add(m[1].split("/").pop()!)
  for (const m of src.matchAll(/\bimport\s*\(([\s\S]*?)\)/g)) {
    for (const line of m[1].split("\n")) {
      const t = line.trim(); if (!t || t.startsWith("//")) continue
      const q = t.match(/^(?:([A-Za-z_]\w*)\s+)?"([^"]+)"/)
      if (q) pkgAliases.add(q[1] ?? q[2].split("/").pop()!)
    }
  }
  // stated variable types: `var x T`, `var x = T{...}`, `var x = &T{...}`, `x := T{...}`, `x := &T{...}`, `x T` (param)
  const varType = new Map<string, string>()
  const put = (n:string,t:string) => { if (n && t) varType.set(n, t.replace(/^\*|\[\]|\*$/g,"")) }
  for (const m of src.matchAll(/\bvar\s+([A-Za-z_]\w*)\s+([A-Za-z_][\w.]*)(?=[\s=,)]|$)/g)) put(m[1], m[2])
  for (const m of src.matchAll(/\bvar\s+([A-Za-z_]\w*)\s*=\s*&?([A-Za-z_][\w.]*)\{/g)) put(m[1], m[2])
  for (const m of src.matchAll(/([A-Za-z_]\w*)\s*:?=\s*&?([A-Za-z_][\w.]*)\{/g)) put(m[1], m[2])
  for (const m of src.matchAll(/([A-Za-z_]\w*)\s+([A-Za-z_][\w.]*)\s*[,)]/g)) put(m[1], m[2])
  let r: any; try { r = await parseFile(f, root, {}) } catch { continue }
  for (const e of r.relationships ?? []) {
    if (String(e.type) !== "uses") continue
    const md = e.metadata ?? {}
    if (md.isStdlib === true || md.languageNamespace !== undefined) continue
    const sel = md.selectorText ? String(md.selectorText) : ""
    if (!sel) { census["no-receiver(bare id)"] = (census["no-receiver(bare id)"]??0)+1; continue }
    const recv = sel.slice(0, sel.lastIndexOf("."))
    const leafName = recv.includes(".") ? null : recv
    total++
    if (leafName && pkgAliases.has(leafName)) { census["PACKAGE qualifier -> no owner"] = (census["PACKAGE qualifier -> no owner"]??0)+1; continue }
    const ty = leafName ? varType.get(leafName) : undefined
    if (ty) { withOwner++; census[`TYPE via stated type -> owner=${ty.includes(".")?"pkg.Type":ty}`] = (census[`TYPE via stated type -> owner=${ty.includes(".")?"pkg.Type":ty}`]??0)+1
      if (ex.length<8) ex.push(`recv=${recv.padEnd(18)} type=${ty.padEnd(22)} ${f.split("/repositories/")[1]}:${e.line_number}`) }
    else { census["UNKNOWN -> emit nothing"] = (census["UNKNOWN -> emit nothing"]??0)+1 }
  }
}
console.log(`selector rows examined = ${total}, of which an owner is DERIVABLE = ${withOwner}`)
for (const [k,v] of Object.entries(census).sort((a,b)=>b[1]-a[1]).slice(0,10)) console.log(`  ${k.padEnd(44)} ${v}`)
console.log("\nexamples with a derivable owner:"); for (const x of ex) console.log("  "+x)
