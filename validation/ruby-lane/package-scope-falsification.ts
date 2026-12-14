import Database from "better-sqlite3"
import { copyFileSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { applyP02BindingGates } from "./src/ast/parallel-indexer"
const src = process.argv[2]
const dir = mkdtempSync(join(tmpdir(), "rf-"))
const db = join(dir, "brain.db"); copyFileSync(src, db)
const c0 = new Database(db)
const pid = (c0.prepare("SELECT project_id p FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").get() as any).p
const con: any = { run: (s: string) => ({ changes: Number(c0.prepare(s).run()?.changes ?? 0) }) }
const ins = c0.prepare(`INSERT INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id,
  relationship_type, target_external, line_number, confidence, metadata)
  VALUES (?,?,NULL,NULL,'calls',?,1,0.5, json(?))`)
const refutable = (c0.prepare(`SELECT name FROM brain_symbol WHERE project_id=? AND name IN ('render','app','call','settings') LIMIT 1`).get(pid) as any).name
const P = "5eeb0f616e19ccaf713e8eaeddc24f0ec1512b60:rel:FAKE:"
ins.run(P+"A:calls:1", pid, refutable, JSON.stringify({ packageScope: { package: "minitest", name: refutable } }))
ins.run(P+"B:calls:2", pid, "fake_zzr", JSON.stringify({ packageScope: { package: "", name: "fake_zzr" } }))
ins.run(P+"C:calls:3", pid, "row_name_zzs", JSON.stringify({ packageScope: { package: "minitest", name: "other_zzt" } }))
ins.run(P+"D:calls:4", pid, "unrefutable_zzq", JSON.stringify({ packageScope: { package: "minitest", name: "unrefutable_zzq" } }))
applyP02BindingGates(con, pid)
const show = (label: string, tag: string, want: boolean) => {
  const r = c0.prepare(`SELECT json_extract(metadata,'$.isExternalTarget') e, json_extract(metadata,'$.externalReason') er FROM brain_relationship WHERE id=?`).get(P+tag) as any
  const got = r?.e === 1
  console.log(`  ${got===want?"PASS":"FAIL"}  ${label.padEnd(46)} promoted=${String(got).padEnd(5)} reason=${r?.er ?? "null"}`)
  return got === want
}
console.log(`FALSIFICATION (on a copy; refutable symbol: ${refutable})`)
let ok = true
ok = show("A: packageScope names a PROJECT symbol", "A:calls:1", false) && ok
ok = show("B: packageScope.package EMPTY", "B:calls:2", false) && ok
ok = show("C: packageScope.name != target_external", "C:calls:3", false) && ok
ok = show("D: POSITIVE control, unrefutable", "D:calls:4", true) && ok
console.log(`\nFALSIFICATION: ${ok ? "PASS" : "FAIL"}`)
c0.close()
