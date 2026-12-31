// Which unproven-receiver targets are members declared by a TypeScript lib interface
// (Array/String/Number/Date/Map/Set/Promise/HTMLElement/...)?
import Database from "better-sqlite3"
import * as fs from "node:fs"
import * as style from "node:path"

const libDir = "node_modules/typescript/lib"
const LIB_INTF_NAMES = ["Array", "ReadonlyArray", "String", "Number", "Boolean", "Date", "Map", "Set", "WeakMap", "WeakSet", "Promise", "RegExp", "Error", "Function", "Symbol", "BigInt", "Object", "HTMLElement", "Element", "Node", "Event", "EventTarget", "Document", "Window", "CSSStyleDeclaration", "URL", "URLSearchParams", "Headers", "Response", "Request", "Blob", "File", "FormData", "Float32Array", "Float64Array", "Int32Array", "Uint8Array", "Uint32Array", "ArrayBuffer", "DataView", "Iterator", "Iterable", "AsyncIterable", "AsyncIterator", "Generator"]
const memberSets = new Map<string, Set<string>>()
for (const f of fs.readdirSync(libDir).filter((x) => x.startsWith("lib.") && x.endsWith(".d.ts"))) {
  const text = fs.readFileSync(style.join(libDir, f), "utf8")
  for (const intf of LIB_INTF_NAMES) {
    // locate `interface <name>` at line start (with optional type params), then scan its body
    let from = 0
    while (true) {
      const at = text.indexOf(`interface ${intf}`, from)
      if (at < 0) break
      const before = at === 0 ? "\n" : text[at - 1]!
      if (before !== "\n") { from = at + 1; continue }
      const afterName = at + `interface ${intf}`.length
      const c = text[afterName] ?? ""
      if (c !== " " && c !== "<" && c !== "{" && c !== "\n" && c !== "\r") { from = at + 1; continue }
      let i = text.indexOf("{", at)
      if (i < 0) break
      let depth = 0
      let seg = ""
      for (; i < text.length; i++) {
        const ch = text[i]!
        if (ch === "{") { depth++; if (depth === 1) { seg = ""; continue } }
        if (ch === "}") { depth--; if (depth === 0) break }
        if (depth === 1) seg += ch
      }
      const body = seg.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
      if (!memberSets.has(intf)) memberSets.set(intf, new Set())
      const set = memberSets.get(intf)!
      let d2 = 0, idx = 0
      while (idx < body.length) {
        const ch = body[idx]!
        if (ch === "{") { d2++; idx++; continue }
        if (ch === "}") { d2--; idx++; continue }
        if (d2 === 0 && /[A-Za-z_$]/.test(ch)) {
          let j = idx
          while (j < body.length && /[A-Za-z0-9_$]/.test(body[j]!)) j++
          const id = body.slice(idx, j)
          if (body[j] === "(" || (body[j] === "?" && body[j + 1] === "(")) set.add(id)
          idx = j
          continue
        }
        idx++
      }
      from = at + 1
    }
  }
}
console.log("interfaces loaded:", memberSets.size, "Array members:", memberSets.get("Array")?.size, "String members:", memberSets.get("String")?.size)

const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`SELECT r.target_external AS leaf, r.metadata AS md FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND sf.language IN ('typescript','tsx') AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy')='withdrawn-unproven-receiver'`).all(pid) as any[]
const byLeaf: Record<string, number> = {}
for (const r of rows) byLeaf[String(r.leaf ?? "")] = (byLeaf[String(r.leaf ?? "")] ?? 0) + 1
const top = Object.entries(byLeaf).sort((a, b) => b[1] - a[1]).slice(0, 40)
let inLib = 0
for (const [leaf, c] of top) {
  const kinds: string[] = []
  for (const [k, set] of memberSets) if (set.has(leaf)) kinds.push(k)
  if (kinds.length > 0) inLib += c
  console.log(`${leaf} | ${c} | ${kinds.slice(0, 5).join(",")}`)
}
console.log("top-40 rows whose leaf is a lib interface member:", inLib)
