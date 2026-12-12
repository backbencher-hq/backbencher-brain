// PATT-024: can the index tell an EXECUTABLE reference from a mere occurrence?
// If it can, the name channel can be made structural without any new regex.
import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
const rows: any[] = db.prepare(
  "SELECT target_external ext, metadata m FROM brain_relationship WHERE target_external IS NOT NULL AND target_external<>'' AND metadata LIKE '%callExpression%' LIMIT 3").all()
for (const r of rows) console.log("CALLEXP:", String(r.ext).slice(0,50), "|", String(r.m).slice(0,200))
console.log("\n--- isBareRead / localBinding examples ---")
for (const r of db.prepare("SELECT target_external ext, metadata m FROM brain_relationship WHERE metadata LIKE '%isBareRead%' LIMIT 3").all() as any[])
  console.log("BARE:", String(r.ext).slice(0,50), "|", String(r.m).slice(0,200))
const flags = ["callExpression","isBareRead","localBinding","selectorExpression","isMessageArgument","isConstructor","isImport","fileLevel"]
console.log("\n--- flag counts over external rows ---")
for (const f of flags) {
  const c: any = db.prepare(`SELECT COUNT(*) c FROM brain_relationship WHERE target_external IS NOT NULL AND target_external<>'' AND metadata LIKE ?`).get(`%"${f}"%`)
  console.log(`  ${f.padEnd(20)} ${c.c}`)
}
