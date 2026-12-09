import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { bbProjectsDir } = await import(path.join(ROOT, "src/util/bb-data-dir.ts"))
const Database = (await import(path.join(ROOT, "node_modules/better-sqlite3/lib/index.js"))).default
const proj = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const db = new Database(path.join(bbProjectsDir(), pid, "brain.db"), { readonly: true, fileMustExist: true })
const q = (s: string) => (db.prepare(s).get() as any)
console.log(JSON.stringify({
  corpus: proj, projectId: pid,
  symbols: q("SELECT COUNT(*) n FROM brain_symbol").n,
  files: q("SELECT COUNT(*) n FROM brain_file").n,
  relationships: q("SELECT COUNT(*) n FROM brain_relationship").n,
  distinctNames: q("SELECT COUNT(DISTINCT name) n FROM brain_symbol").n,
  namesWithMultipleCopies: q("SELECT COUNT(*) n FROM (SELECT name FROM brain_symbol GROUP BY name HAVING COUNT(*)>1)").n,
}))
db.close()
