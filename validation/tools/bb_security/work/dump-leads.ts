// Dump every stored bb_security lead for a project as JSON, for the precision audit.
// Read-only against the index. Never writes.
//
// Run: BB_DATA_DIR=... npx tsx validation/tools/bb_security/work/dump-leads.ts
import { BrainDatabase } from "../../../../src/brain/database"

const projectId = process.argv[2] ?? ""
const out = process.argv[3] ?? ""

if (!projectId) {
  console.error("usage: dump-leads.ts <projectId> [outfile]")
  process.exit(2)
}

const raw: any = await BrainDatabase.getRawInstance(projectId, { readonly: true })

const rows = raw
  .prepare(
    `SELECT f.id, f.project_id, f.file_id, f.source_symbol_id, f.sink_symbol_id,
            f.vulnerability_type, f.severity, f.state, f.tier, f.rule_id,
            f.source_line, f.sink_line, f.evidence, f.time_created,
            bf.relative_path AS rel_path, bf.language AS language, bs.name AS symbol_name
       FROM brain_security_flow f
       LEFT JOIN brain_file bf ON bf.id = f.file_id
       LEFT JOIN brain_symbol bs ON bs.id = f.sink_symbol_id
      WHERE f.project_id = ?
      ORDER BY bf.relative_path, f.sink_line, f.rule_id`,
  )
  .all(projectId) as any[]

const parsed = rows.map((r) => {
  let ev: any = null
  try {
    ev = JSON.parse(r.evidence)
  } catch {
    ev = null
  }
  return {
    id: r.id,
    file: r.rel_path,
    fileId: r.file_id,
    language: r.language,
    symbolName: r.symbol_name,
    sourceSymbolId: r.source_symbol_id,
    sinkSymbolId: r.sink_symbol_id,
    vulnerability: r.vulnerability_type,
    severity: r.severity,
    state: r.state,
    tier: r.tier,
    ruleId: r.rule_id,
    sourceLine: r.source_line,
    sinkLine: r.sink_line,
    evidence: ev && {
      argumentText: ev.argumentText,
      dynamic: ev.dynamic,
      reachPath: ev.reachPath,
      source: ev.source && { line: ev.source.line, text: ev.source.text, ruleId: ev.source.ruleId },
      sink: ev.sink && { line: ev.sink.line, text: ev.sink.text, ruleId: ev.sink.ruleId },
    },
  }
})

const payload = JSON.stringify(parsed, null, 2)
if (out) {
  const { writeFileSync } = await import("node:fs")
  writeFileSync(out, payload + "\n")
  console.error(`wrote ${parsed.length} lead(s) to ${out}`)
} else {
  process.stdout.write(payload + "\n")
}
process.exit(0)
