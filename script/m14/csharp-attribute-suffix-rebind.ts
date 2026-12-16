#!/usr/bin/env -S npx tsx
/**
 * C# attribute-suffix rebind — DRY-RUN by default.
 *
 *   npx tsx script/m14/csharp-attribute-suffix-rebind.ts --db <store.db>
 *   npx tsx script/m14/csharp-attribute-suffix-rebind.ts --db <store.db> --apply [--allow-live]
 *
 * Without `--apply` the store is opened READ-ONLY. `--apply` refuses a store with an active
 * `.index.lock`, and refuses the LIVE store under `.tmp-csharp-lane/bb-head/` unless
 * `--allow-live` is passed explicitly.
 */
import Database from "better-sqlite3"
import { existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { applyCSharpAttributeSuffixRebind } from "../../src/ast/csharp-attribute-suffix-rebind"

const argv = process.argv.slice(2)
const argOf = (name: string): string | undefined => {
  const eq = argv.find((a) => a.startsWith(`${name}=`))
  if (eq) return eq.slice(name.length + 1)
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : undefined
}
const APPLY = argv.includes("--apply")
const ALLOW_LIVE = argv.includes("--allow-live")
const JSON_MODE = argv.includes("--json")
const dbArg = argOf("--db")
if (!dbArg) {
  console.error("usage: csharp-attribute-suffix-rebind.ts --db <store.db> [--apply] [--allow-live] [--json]")
  process.exit(2)
}
const dbPath = resolve(dbArg)
if (!existsSync(dbPath)) {
  console.error(`no store at ${dbPath}`)
  process.exit(2)
}
if (APPLY && dbPath.includes(join(".tmp-csharp-lane", "bb-head")) && !ALLOW_LIVE) {
  console.error(`refusing --apply on ${dbPath}: it looks like the LIVE store. Pass --allow-live.`)
  process.exit(2)
}
if (APPLY && existsSync(join(dirname(dbPath), ".index.lock"))) {
  console.error(`refusing --apply: ${join(dirname(dbPath), ".index.lock")} exists`)
  process.exit(2)
}
const db = new Database(dbPath, APPLY ? {} : { readonly: true })
db.pragma("busy_timeout = 30000")
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const count = (q: string): number => Number((db.prepare(q).get(pid) as any).c)
const gapBefore = count(
  `SELECT COUNT(*) c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
    WHERE r.project_id=? AND lower(COALESCE(sf.language,''))='csharp' AND r.target_symbol_id IS NULL AND json_extract(COALESCE(r.metadata,'{}'),'$.bindingPolicy') IS NULL`,
)
const out = applyCSharpAttributeSuffixRebind(db as any, pid, { dryRun: !APPLY })
console.log(`C# attribute-suffix rebind — ${APPLY ? "APPLY" : "DRY-RUN (read-only)"} → ${dbPath}`)
console.log(`project ${pid}`)
console.log(`  scanned ${out.scanned} · bound ${out.bound} (via alias ${out.boundViaAlias}) · no-candidate ${out.noCandidate} · ambiguous ${out.ambiguous} · not-visible ${out.notVisible}`)
const gapAfter = count(
  `SELECT COUNT(*) c FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
    WHERE r.project_id=? AND lower(COALESCE(sf.language,''))='csharp' AND r.target_symbol_id IS NULL AND json_extract(COALESCE(r.metadata,'{}'),'$.bindingPolicy') IS NULL`,
)
console.log(`  csharp GAP ${gapBefore} -> ${gapAfter}`)
if (JSON_MODE) console.log(JSON.stringify(out, null, 2))
if (!APPLY) console.log("  (dry run — pass --apply to write)")
db.close()
