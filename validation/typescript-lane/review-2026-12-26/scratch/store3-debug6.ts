import Database from "better-sqlite3"
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
const bases = readdirSync(tmpdir()).filter((d) => d.startsWith("s3-da3-")).map((d) => join(tmpdir(), d)).sort()
const base = bases[bases.length - 1]!
const dbp = join(base, "data", "projects", readdirSync(join(base, "data", "projects"))[0]!, "brain.db")
const db = new Database(dbp)
for (const r of db.prepare("SELECT relationship_type t, target_external te, target_symbol_id ts, metadata FROM brain_relationship WHERE relationship_type='calls'").all() as any[]) console.log(JSON.stringify({t:r.t, te:r.te, ts:r.ts, md:r.metadata}))
