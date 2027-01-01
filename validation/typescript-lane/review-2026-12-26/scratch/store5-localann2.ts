// Tighter rule: reject also when another un-annotated declaration of recv exists in the body
// (const/let/var recv =) or a nested parameter `recv` without a type (`(recv)`, `(recv,`, `, recv)`).
import Database from "better-sqlite3"
import { typescriptLibInterfaceMembers, typescriptLibMemberSets } from "../../../../src/ast/typescript-lib-external-declaration"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`SELECT r.id, r.target_external leaf, r.metadata md, ss.parameters params, ss.source_text body, sf.relative_path f, ss.name srcName FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts') AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy')='withdrawn-unproven-receiver'`).all(pid) as any[]
const sets = typescriptLibMemberSets()
let strict = 0
const samples: string[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const ce = String(md.calleeExpression ?? "").split("\n")[0]!.trim()
  const dot = ce.indexOf(".")
  if (dot <= 0) continue
  const recv = ce.slice(0, dot); const member = ce.slice(dot + 1)
  if (ce !== `${recv}.${member}`) continue
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(recv)) continue
  let params: any[] = []; try { params = JSON.parse(r.params ?? "[]") } catch {}
  if (params.some((p: any) => p?.name === recv)) continue
  const body = String(r.body ?? "")
  const decls: string[] = []
  for (const kw of ["const ", "let ", "var "]) {
    let from = 0
    while (true) {
      const at = body.indexOf(kw + recv + ":", from)
      if (at < 0) break
      let i = at + kw.length + recv.length + 1
      while (i < body.length && (body[i] === " " || body[i] === "\t")) i++
      let ty = ""
      while (i < body.length) { const c = body[i]!; if (c === "\n" || c === ";" || c === "=") break; ty += c; i++ }
      decls.push(ty.trim()); from = at + kw.length
    }
  }
  if (decls.length !== 1) continue
  // Any other declaration of recv (unannotated) or nested parameter spelling of recv?
  let shadowed = false
  for (const pat of [`(${recv}:`, `(${recv}?`, `, ${recv}:`, `, ${recv}?`, `...${recv}:`]) if (body.includes(pat)) shadowed = true
  for (const kw of ["const ", "let ", "var "]) {
    let from = 0
    while (!shadowed) {
      const at = body.indexOf(kw + recv + " ", from)
      if (at < 0) break
      const tail = body.slice(at + kw.length + recv.length + 1, at + kw.length + recv.length + 3)
      if (tail.startsWith("=")) { shadowed = true; break }
      from = at + kw.length
    }
  }
  if (shadowed) continue
  const ty = decls[0]!
  const isString = ty === "string" || ty === "String"
  const isArray = (ty.endsWith("[]") && ty.length > 2 && !ty.slice(0, -2).includes(" ")) || ty.startsWith("Array<") || ty.startsWith("ReadonlyArray<") || (ty.startsWith("[") && ty.endsWith("]"))
  const base = ty.replace(/<.*$/, "").replace(/\[\]$/, "").trim()
  const libSet = !isString && !isArray ? typescriptLibInterfaceMembers(base) : null
  const declaredBy = sets?.byName.get(member)
  if (!declaredBy) continue
  const intf = isString ? (declaredBy.has("String") ? "String" : null) : isArray ? (declaredBy.has("Array") ? "Array" : declaredBy.has("ReadonlyArray") ? "ReadonlyArray" : null) : (libSet && libSet.has(member) ? base : null)
  if (!intf) continue
  strict++; if (samples.length < 12) samples.push(`${recv}: ${ty} .${member} @ ${r.f} in ${r.srcName}`)
}
console.log("strict (no shadow) local-annotated rows:", strict)
console.log(JSON.stringify(samples, null, 1))
db.close()
