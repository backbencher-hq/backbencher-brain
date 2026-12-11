// IMP false-NEGATIVE probe: bb_impact roots at ONE copy of a name.
// Measures the dependents of the picked copy against the UNION over every stored copy.
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const Database = (await import(path.join(ROOT, "node_modules/better-sqlite3/lib/index.js"))).default
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { bbProjectsDir } = await import(path.join(ROOT, "src/util/bb-data-dir.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))

const proj = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const dbPath = path.join(bbProjectsDir(), pid, "brain.db")
const db = new Database(dbPath, { readonly: true, fileMustExist: true })
const KINDS = ["calls", "instantiates", "extends", "implements"]
const q = (sql: string, ...a: any[]) => db.prepare(sql).all(...a) as any[]

// Candidate names: several stored copies AND enough reverse edges to matter.
const cands = q(
  `SELECT name, COUNT(*) copies FROM brain_symbol GROUP BY name HAVING copies BETWEEN 2 AND 40
     ORDER BY copies DESC`,
)
const h = (createToolHandlers() as any).bb_impact
const kinds = KINDS.map(() => "?").join(",")
const rows: any[] = []
for (const c of cands) {
  const union = q(
    `WITH copies AS (SELECT id FROM brain_symbol WHERE name = ?),
          deps AS (SELECT DISTINCT r.source_symbol_id src FROM copies c
                   JOIN brain_relationship r ON r.target_symbol_id = c.id
                   WHERE r.relationship_type IN (${kinds}))
     SELECT COUNT(DISTINCT src) n FROM deps`,
    c.name, ...KINDS,
  )[0].n as number
  if (union < 8) continue
  rows.push({ name: c.name, copies: c.copies, union })
  if (rows.length >= 40) break
}
db.close()

const out: any[] = []
for (const r of rows) {
  const res = await h({ symbol: r.name }, { projectPath: proj, projectId: pid })
  if (res.isError) { out.push({ ...r, error: res.content.map((i: any) => i.text).join("\n").slice(0, 120) }); continue }
  const j = JSON.parse(res.content.map((i: any) => i.text).join("\n"))
  const directIds = new Set((j.data.impact as any[]).filter((d) => d.depth === 0).map((d) => d.id.split(":").slice(1).join(":")))
  const answered = j.summary.directCount
  // The answered set only covers the picked copy. Report the declared ambiguity and the union gap.
  const missing = Math.max(0, r.union - (answered ?? 0))
  out.push({
    name: r.name, copies: r.copies, unionDependents: r.union,
    nameMatches: j.data.rootMatch?.nameMatches, pickedFile: j.data.root.file,
    answeredDirect: answered, shownCount: j.summary.shownCount,
    missingVsUnion: missing,
    missingPctOfUnion: r.union > 0 ? +(100 * missing / r.union).toFixed(1) : null,
    declaresUnion: Object.keys(j.summary).some((k) => k.toLowerCase().includes("crosscopy")),
  })
}
out.sort((a, b) => (b.missingPctOfUnion ?? 0) - (a.missingPctOfUnion ?? 0))
console.log(JSON.stringify(out, null, 1))
