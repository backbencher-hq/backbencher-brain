// Build a REAL subset of the bettercap index so the scaling law gets a mid-size point
// instead of a 431x jump from a 260-edge toy fixture. Copies every table, then trims
// brain_relationship / brain_symbol / brain_file to a prefix of files, keeping only rows
// that reference those files. VACUUM keeps it small (disk is at 100%).
import { DatabaseSync } from "node:sqlite"
import { copyFileSync, mkdirSync, rmSync } from "node:fs"
import path from "node:path"
const [src, dst, fileCountRaw] = process.argv.slice(2)
const fileCount = Number(fileCountRaw)
mkdirSync(path.dirname(dst), { recursive: true })
for (const ext of ["", "-wal", "-shm"]) { try { rmSync(dst + ext) } catch {} }
copyFileSync(src, dst)
const db = new DatabaseSync(dst)
db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=OFF;")
const keepFiles = new Set((db.prepare("SELECT id FROM brain_file ORDER BY id LIMIT ?").all(fileCount) as any[]).map(r => r.id))
db.exec("BEGIN")
db.exec("CREATE TEMP TABLE kf(id TEXT PRIMARY KEY)")
const ins = db.prepare("INSERT INTO kf(id) VALUES (?)")
for (const f of keepFiles) ins.run(f)
db.exec("DELETE FROM brain_symbol WHERE file_id NOT IN (SELECT id FROM kf)")
db.exec("DELETE FROM brain_import WHERE file_id NOT IN (SELECT id FROM kf)")
db.exec("DELETE FROM brain_file WHERE id NOT IN (SELECT id FROM kf)")
// relationship: keep only rows whose both ends are symbol ids we still have (or external)
db.exec("DELETE FROM brain_relationship WHERE source_symbol_id IS NOT NULL AND source_symbol_id NOT IN (SELECT id FROM brain_symbol)")
db.exec("DELETE FROM brain_relationship WHERE target_symbol_id IS NOT NULL AND target_symbol_id NOT IN (SELECT id FROM brain_symbol)")
db.exec("COMMIT")
db.exec("VACUUM")
const c = (q: string) => Number((db.prepare(q).get() as any).c)
console.log(JSON.stringify({ db: dst, rel: c("SELECT COUNT(*) c FROM brain_relationship"), sym: c("SELECT COUNT(*) c FROM brain_symbol"), files: c("SELECT COUNT(*) c FROM brain_file") }))
db.close()
