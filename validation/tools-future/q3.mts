// CORRECTED criterion-6 probe. Ground truth is now taken FROM THE INDEX
// (brain_symbol -> brain_file), not from my guesses. Only symbols with exactly
// ONE copy are used, so "correct file" is unambiguous — a 6-copy name has no
// single right answer and would make the probe unscoreable.
import { spawnSync } from "node:child_process"
const ROOT = "<corpus-root>/SampleApp"; const cwd = process.cwd()
const DB = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"

function sql(q: string): string {
  const r = spawnSync("sqlite3", [`file:${DB}?mode=ro`, q], { encoding: "utf8" })
  return (r.stdout ?? "").trim()
}
// single-copy symbols, in the app's own code
const rows = sql(`
  SELECT s.name, f.relative_path
  FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
  WHERE f.relative_path LIKE 'lib/%' AND s.symbol_type IN ('class','enum','interface')
  GROUP BY s.name HAVING COUNT(*) = 1
  ORDER BY f.relative_path LIMIT 12`).split("\n").filter(Boolean).map((l) => l.split("|") as [string,string])

function run(tool: string, args: Record<string, unknown>): string {
  const r = spawnSync("npx", ["tsx","src/cli/index.ts","tool",tool,"--dir",ROOT,"--args",JSON.stringify(args)],
    { cwd, encoding:"utf8", timeout:200_000, env:{...process.env, BB_NO_AUTO_REFRESH:"1"} })
  return `${r.stdout ?? ""}`
}
const EXT = /\.(dart|ts|tsx|js|jsx|mjs|py|go|java|kt|rs|rb|swift|cs|cpp|c|php|md|json|sql|yml|yaml|svg)$/
function candidates(out: string): string[] {
  const res: string[] = []
  for (const tok of out.split(/[\s,()\[\]]+/)) {
    const t = tok.replace(/:\d+(-\d+)?$/, "")
    if (!t.includes("/") || !EXT.test(t)) continue
    if (!res.includes(t)) res.push(t)
  }
  return res
}
let t1=0, t3=0
const lines: string[] = []
for (const [name, want] of rows) {
  const got = candidates(run("bb_search", { query: name, limit: 3 }))
  const i = got.findIndex((g) => g === want || g.endsWith("/"+want) || want.endsWith("/"+g))
  const r = i === -1 ? null : i+1
  if (r===1) t1++
  if (r && r<=3) t3++
  lines.push(`${name.padEnd(26)} rank=${String(r??"-").padStart(2)}  want=${want}  got=${got.slice(0,2).join(", ")||"none"}`)
}
console.log(lines.join("\n"))
console.log(`\nbb_search  top1=${t1}/${rows.length} (${(t1/rows.length*100).toFixed(0)}%)  top3=${t3}/${rows.length} (${(t3/rows.length*100).toFixed(0)}%)`)
