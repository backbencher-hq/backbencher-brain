// Split the withdrawn-unproven-receiver bucket by provable receiver evidence:
//  A. parameter annotation of the enclosing symbol gives a lib type (string / T[] / Array<T> /
//     ReadonlyArray<T> / Record / Promise / Date / Map / Set / number)
//  B. simple literal receiver (`'x'.trim`, `['a'].includes`) — single member call, no chain
//  C. everything else
import Database from "better-sqlite3"

const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.id, r.target_external AS leaf, r.metadata AS md, sf.relative_path AS f,
         ss.parameters AS params, ss.name AS srcName, ss.line_start AS ls, ss.line_end AS le
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy') = 'withdrawn-unproven-receiver'
`).all(pid) as any[]

const ARR = new Set(["push", "pop", "shift", "unshift", "slice", "splice", "map", "filter", "forEach", "includes", "indexOf", "lastIndexOf", "join", "concat", "reduce", "reduceRight", "find", "findIndex", "some", "every", "sort", "reverse", "flat", "flatMap", "fill", "at", "keys", "values", "entries", "copyWithin", "findLast", "findLastIndex", "toSorted", "toReversed", "toSpliced", "with"])
const STR = new Set(["trim", "trimStart", "trimEnd", "split", "replace", "replaceAll", "match", "matchAll", "search", "startsWith", "endsWith", "includes", "indexOf", "lastIndexOf", "slice", "substring", "substr", "toLowerCase", "toUpperCase", "charAt", "charCodeAt", "codePointAt", "padStart", "padEnd", "repeat", "at", "concat", "localeCompare", "normalize"])

let a = 0, b = 0, c = 0
const aSamples: string[] = []
const bSamples: string[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const ce = String(md.calleeExpression ?? "")
  const leaf = String(r.leaf ?? "")
  let params: any[] = []
  try { params = JSON.parse(r.params ?? "[]") } catch {}
  // A: calleeExpression is `ident.<leaf>` with ident a parameter of the source symbol
  const firstLine = ce.split("\n")[0]!.trim()
  const head = ce.split(/[.]/)[0]!
  const simple = ce === `${head}.${leaf}` || firstLine === `${head}.${leaf}`
  if (simple && head.length > 0 && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(head)) {
    const p = params.find((x: any) => x?.name === head)
    if (p) {
      const t = String(p.type ?? "").trim()
      const arrType = t.endsWith("[]") || t.startsWith("Array<") || t.startsWith("ReadonlyArray<")
      if ((arrType && ARR.has(leaf)) || ((t === "string" || t === "String") && STR.has(leaf))) {
        a++
        if (aSamples.length < 15) aSamples.push(`${head}: ${t} .${leaf} @ ${r.f}`)
        continue
      }
    }
  }
  // B: root literal array/string, single member call (no chain)
  const txt = ce.trim()
  const startsArr = txt.startsWith("[")
  const startsStr = txt.startsWith("'") || txt.startsWith('"') || txt.startsWith("`")
  if ((startsArr || startsStr) && txt.endsWith(`.${leaf}`) && txt.indexOf(")") < 0) {
    if ((startsArr && ARR.has(leaf)) || (startsStr && STR.has(leaf))) {
      b++
      if (bSamples.length < 15) bSamples.push(`${txt.slice(0, 40)} @ ${r.f}`)
      continue
    }
  }
  c++
}
console.log("A param-typed lib:", a, "| B literal single-call:", b, "| C other:", c, "of", rows.length)
console.log("A:", JSON.stringify(aSamples, null, 1))
console.log("B:", JSON.stringify(bSamples, null, 1))
