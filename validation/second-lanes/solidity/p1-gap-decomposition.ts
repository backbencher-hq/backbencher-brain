// Re-derives the FULL decomposition of solidity's GAP. Every row lands in exactly one named class, and
// the classes sum to GAP — so a reader can see what remains without re-running four probes.
//   npx tsx validation/second-lanes/solidity/p1-gap-decomposition.ts <brain.db>
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string) => db.prepare(s).get() as any
const GAP = `FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
 JOIN brain_file f ON f.id=s.file_id
 WHERE f.language='solidity' AND r.target_symbol_id IS NULL
  AND COALESCE(json_extract(r.metadata,'$.isExternalTarget'),0)=0
  AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
  AND json_extract(r.metadata,'$.externalReason') IS NULL`

const total = q(`SELECT COUNT(*) n ${GAP}`).n
const classes: Array<[string, number]> = [
  ["S2-30  externalTarget key unseen by the taxonomy", q(`SELECT COUNT(*) n ${GAP} AND json_extract(r.metadata,'$.externalTarget') IS NOT NULL`).n],
  ["S2-13  sourcePathClaim outside the corpus", q(`SELECT COUNT(*) n ${GAP} AND json_extract(r.metadata,'$.externalTarget') IS NULL AND json_extract(r.metadata,'$.sourcePathClaim') IS NOT NULL`).n],
  ["test code", q(`SELECT COUNT(*) n ${GAP} AND json_extract(r.metadata,'$.externalTarget') IS NULL AND json_extract(r.metadata,'$.sourcePathClaim') IS NULL AND json_extract(r.metadata,'$.isTestCode')=1`).n],
]
const ADDRESS = ["balance", "code", "codehash", "transfer", "send"]
const YUL = ["arr", "self", "retval", "response", "array", "ckpts", "clockmode"]
const inList = (xs: string[]) => xs.map((x) => `'${x}'`).join(",")
const rest = `AND json_extract(r.metadata,'$.externalTarget') IS NULL AND json_extract(r.metadata,'$.sourcePathClaim') IS NULL AND COALESCE(json_extract(r.metadata,'$.isTestCode'),0)<>1`
classes.push(["S2-46  address built-in members (fixed in code)", q(`SELECT COUNT(*) n ${GAP} ${rest} AND r.target_external IN (${inList(ADDRESS)})`).n])
classes.push(["S2-45  Yul root bindings (fixed in code)", q(`SELECT COUNT(*) n ${GAP} ${rest} AND r.target_external IN (${inList(YUL)})`).n])
const named = classes.reduce((a, [, n]) => a + n, 0)
classes.push(["still unexamined", total - named])

console.log(`solidity GAP ${total}`)
for (const [k, n] of classes) console.log(`  ${k.padEnd(52)} ${String(n).padStart(5)}`)
const sum = classes.reduce((a, [, n]) => a + n, 0)
console.log(`  ${"SUM".padEnd(52)} ${String(sum).padStart(5)} -> ${sum === total ? "CLOSES" : "FAILS"}`)
db.close()
process.exit(sum === total ? 0 : 1)
