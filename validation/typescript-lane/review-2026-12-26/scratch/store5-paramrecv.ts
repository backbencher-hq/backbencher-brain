import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.id, r.target_external AS leaf, r.metadata AS md, sf.relative_path AS f,
         ss.parameters AS params, ss.name AS srcName
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy') = 'withdrawn-unproven-receiver'
`).all(pid) as any[]
const ARR_MEMBERS = new Set(["push","pop","shift","unshift","slice","splice","map","filter","forEach","includes","indexOf","lastIndexOf","join","concat","reduce","reduceRight","find","findIndex","some","every","sort","reverse","flat","flatMap","fill","at","keys","values","entries","copyWithin","findLast","findLastIndex","toSorted","toReversed","toSpliced","with"])
const STR_MEMBERS = new Set(["trim","trimStart","trimEnd","split","replace","replaceAll","match","matchAll","search","startsWith","endsWith","includes","indexOf","lastIndexOf","slice","substring","substr","toLowerCase","toUpperCase","charAt","charCodeAt","codePointAt","padStart","padEnd","repeat","split","at","concat","localeCompare","normalize"])
let arrParam = 0, strParam = 0, noParam = 0
const samples: string[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const callee = String(md.calleeExpression ?? "")
  const d = callee.indexOf(".")
  if (d <= 0) { noParam++; continue }
  const head = callee.slice(0, d)
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(head)) { noParam++; continue }
  let params: any[] = []
  try { params = JSON.parse(r.params ?? "[]") } catch {}
  const p = params.find((x: any) => x?.name === head)
  if (!p) { noParam++; continue }
  const t = String(p.type ?? "")
  const leaf = String(r.leaf ?? "")
  if ((t.endsWith("[]") || t.startsWith("Array<") || t.startsWith("ReadonlyArray<")) && ARR_MEMBERS.has(leaf)) {
    arrParam++
    if (samples.length < 12) samples.push(`${leaf} on ${head}: ${t} @ ${r.f}`)
  } else if (t === "string" && STR_MEMBERS.has(leaf)) {
    strParam++
    if (samples.length < 20) samples.push(`${leaf} on ${head}: ${t} @ ${r.f}`)
  } else noParam++
}
console.log("array-param prototype rows:", arrParam, "string-param prototype rows:", strParam, "other:", noParam)
console.log(JSON.stringify(samples, null, 1))
