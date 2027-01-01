// Measure (a) remaining unproven rows by receiver provenance: param-typed with non-string/
// non-array lib types (Function/Date/Map/Set/Promise/RegExp/URL/...), local const annotated
// with a lib type, and (b) the class of rows whose callee head is a `const x: T` in the source.
import Database from "better-sqlite3"

const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.id, r.target_external leaf, r.metadata md, ss.parameters params, ss.source_text body, sf.relative_path f
    FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy')='withdrawn-unproven-receiver'
`).all(pid) as any[]

const LITYPES = ["Function", "Date", "Map", "Set", "WeakMap", "WeakSet", "Promise", "RegExp", "URL", "URLSearchParams", "Headers", "FormData", "Blob", "File", "Error", "Symbol", "BigInt", "ArrayBuffer", "DataView", "Uint8Array", "Float32Array", "Int32Array", "ReadonlyMap", "ReadonlySet", "Iterable", "Iterator", "AsyncIterable", "Generator"]
const byParamType: Record<string, number> = {}
let localAnnotated = 0
const localSamples: string[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const ce = String(md.calleeExpression ?? "").split("\n")[0]!.trim()
  const dot = ce.indexOf(".")
  if (dot <= 0) continue
  const recv = ce.slice(0, dot)
  const member = ce.slice(dot + 1)
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(recv)) continue
  if (ce !== `${recv}.${member}`) continue
  let params: any[] = []
  try { params = JSON.parse(r.params ?? "[]") } catch {}
  const p = params.find((x: any) => x?.name === recv)
  if (p) {
    const t = String(p.type ?? "").trim()
    const base = t.split("|")[0]!.trim().replace(/<.*$/, "").replace(/\[\]$/, "")
    if (LITYPES.includes(base)) byParamType[base] = (byParamType[base] ?? 0) + 1
    continue
  }
  // local const annotation: `const recv: T` / `let recv: T` inside the symbol source text
  const body = String(r.body ?? "")
  for (const kw of ["const ", "let "]) {
    const marker = kw + recv + ":"
    const at = body.indexOf(marker)
    if (at < 0) continue
    let i = at + marker.length
    while (i < body.length && (body[i] === " " || body[i] === "\t")) i++
    let ty = ""
    while (i < body.length) {
      const c = body[i]!
      if (c === "\n" || c === ";" || c === "=") break
      ty += c
      i++
    }
    ty = ty.trim()
    const base = ty.split("|")[0]!.trim().replace(/<.*$/, "").replace(/\[\]$/, "")
    if (ty === "string" || ty === "String" || ty.endsWith("[]") || ty.startsWith("Array<") || ty.startsWith("ReadonlyArray<") || LITYPES.includes(base)) {
      localAnnotated++
      if (localSamples.length < 12) localSamples.push(`${recv}: ${ty} .${member} @ ${r.f}`)
    }
  }
}
console.log("other-lib-typed params:", JSON.stringify(Object.entries(byParamType).sort((a, b) => b[1] - a[1])))
console.log("local annotated (string/array/lib):", localAnnotated)
console.log(JSON.stringify(localSamples, null, 1))
db.close()
