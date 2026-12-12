import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
for (const t of ["brain_relationship"]) {
  const cols: any[] = db.prepare(`PRAGMA table_info(${t})`).all()
  console.log(t + ":", cols.map((c: any) => c.name).join(", "))
}
const kinds: any[] = db.prepare("SELECT relationship_type, COUNT(*) c FROM brain_relationship GROUP BY relationship_type ORDER BY c DESC").all()
console.log("types:", kinds.map((k: any) => `${k.relationship_type}=${k.c}`).join(" "))
