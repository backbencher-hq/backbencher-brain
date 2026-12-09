// IMP-003 (definitive): the answer roots at ONE copy. Measure EXACTLY what is missing —
// the dependents of every OTHER copy of the same name — and whether the answer declares it.
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { bbProjectsDir } = await import(path.join(ROOT, "src/util/bb-data-dir.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const Database = (await import(path.join(ROOT, "node_modules/better-sqlite3/lib/index.js"))).default

const proj = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const db = new Database(path.join(bbProjectsDir(), pid, "brain.db"), { readonly: true, fileMustExist: true })
const KINDS = ["calls", "instantiates", "extends", "implements"]
const kinds = KINDS.map(() => "?").join(",")
const h = (createToolHandlers() as any).bb_impact

const names = process.argv[3]
  ? process.argv[3].split(",")
  : (db.prepare(`SELECT s.name, COUNT(*) copies FROM brain_symbol s
                 WHERE s.symbol_type IN ('function','method','class')
                 GROUP BY s.name HAVING copies BETWEEN 2 AND 60
                 ORDER BY copies DESC`).all() as any[]).map((r) => r.name)

const out: any[] = []
for (const name of names) {
  const copies = db.prepare(
    `SELECT s.id, f.relative_path rel, s.line_start line,
            (SELECT COUNT(DISTINCT r.source_symbol_id) FROM brain_relationship r
              WHERE r.target_symbol_id = s.id AND r.relationship_type IN (${kinds})) own
       FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.name = ?`,
  ).all(...KINDS, name) as any[]
  if (copies.length < 2) continue
  const total = copies.reduce((a, c) => a + (c.own ?? 0), 0)
  if (total < 5) continue

  const res = await h({ symbol: name }, { projectPath: proj, projectId: pid })
  const txt = res.content.map((i: any) => i.text).join("\n")
  if (res.isError) { out.push({ name, copies: copies.length, totalDependentsAcrossCopies: total, refused: txt.slice(0, 90) }); continue }
  const j = JSON.parse(txt)
  const picked = j.data.root.file
  const pickedOwn = copies.find((c) => c.rel === picked)?.own ?? 0
  const otherCopies = copies.filter((c) => c.rel !== picked)
  const dependentsOnOtherCopies = otherCopies.reduce((a, c) => a + (c.own ?? 0), 0)
  const copiesWithDependents = otherCopies.filter((c) => (c.own ?? 0) > 0).length
  out.push({
    name, copies: copies.length, nameMatchesDeclared: j.data.rootMatch?.nameMatches,
    pickedCopy: picked, pickedOwnDependents: pickedOwn,
    answeredDirect: j.summary.directCount, answeredTotal: j.summary.totalCountIfKnown,
    dependentsOnOtherCopies, copiesWithDependents,
    missingShareOfAllDependents: total > 0 ? +(100 * dependentsOnOtherCopies / total).toFixed(1) : 0,
    // Does the answer say ANYTHING about the other copies' dependents?
    declaresCrossCopy: Object.keys(j.summary).some((k) => k.toLowerCase().includes("crosscopy")),
    absence: j.summary.absenceDeclaration ? { declaredAbsent: j.summary.absenceDeclaration.declaredAbsent, reason: j.summary.absenceDeclaration.reason } : null,
  })
}
out.sort((a, b) => (b.dependentsOnOtherCopies ?? 0) - (a.dependentsOnOtherCopies ?? 0))
console.log(JSON.stringify({ corpus: proj, counts: { symbols: (db.prepare("SELECT COUNT(*) n FROM brain_symbol").get() as any).n }, rows: out }, null, 1))
db.close()
