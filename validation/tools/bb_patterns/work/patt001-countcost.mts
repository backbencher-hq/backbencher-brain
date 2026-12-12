import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
for (const q of ["SELECT COUNT(*) c FROM brain_relationship", "SELECT COUNT(*) c FROM brain_symbol", "SELECT COUNT(*) c FROM brain_file"]) {
  const t = performance.now(); const r: any = db.prepare(q).get(); const ms = performance.now() - t
  console.log(q.replace("SELECT COUNT(*) c FROM ", "").padEnd(20), String(r.c).padStart(9), ms.toFixed(0) + "ms")
}
