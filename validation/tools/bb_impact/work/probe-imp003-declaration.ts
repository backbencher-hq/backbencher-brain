// IMP-003 prover: the cross-copy scope is DECLARED, prominently, and the numbers agree
// with an independent count of the same population.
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
const k = KINDS.map(() => "?").join(",")
const h = (createToolHandlers() as any).bb_impact
let fail = 0
const check = (label: string, ok: boolean, detail = "") => { if (!ok) { fail++; console.log(`  FAIL ${label} ${detail}`) } else console.log(`  ok   ${label}`) }

for (const sym of ["read", "light", "copyWith", "WalletResult", "dispose"]) {
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: pid })
  if (r.isError) { console.log(`${sym}: refused — ${r.content[0].text.slice(0, 80)}`); continue }
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const s = j.summary
  const cc = s.crossCopy
  // independent ground truth
  // RAW stored rows, which is the population the declaration counts and the same
  // population `bb_graph`'s GRPH-007 `callersAcrossCopies` counts. NOT distinct
  // (source,target) pairs: one caller with three call sites is three rows here,
  // exactly as it is in the graph door, so the two tools agree to the row.
  const independent = (db.prepare(
    `SELECT COUNT(*) rows FROM brain_symbol c
       JOIN brain_relationship r ON r.target_symbol_id = c.id
      WHERE c.project_id = ? AND c.name = ? AND r.relationship_type IN (${k})`).get(pid, sym, ...KINDS) as any).rows
  console.log(`\n=== ${sym}: nameMatches=${j.data.rootMatch?.nameMatches} shown=${s.shownCount} direct=${s.directCount}`)
  if ((j.data.rootMatch?.nameMatches ?? 1) > 1) {
    check("scopeStatement present", typeof s.scopeStatement === "string" && s.scopeStatement.length > 40, String(s.scopeStatement).slice(0, 60))
    check("scope.ambiguousCrossCopies true", s.scope?.ambiguousCrossCopies === true)
  } else {
    // The negative control: a UNIQUE name must not cry wolf.
    check("unique name declares NOTHING", s.scopeStatement === null && s.crossCopy === null && s.scope?.ambiguousCrossCopies === false)
  }
  check("scope.aggregation single-copy", s.scope?.aggregation === "single-copy")
  if ((j.data.rootMatch?.nameMatches ?? 1) > 1) {
    // A gate that SKIPS when the declaration is missing cannot go red on the
    // defect it exists for. Presence is asserted BEFORE anything reads it.
    check("crossCopy PRESENT on the wire", cc !== null && cc !== undefined, "absent from summary")
    check("scopeStatement PRESENT on the wire", typeof s.scopeStatement === "string" && s.scopeStatement.length > 40)
  }
  if (cc) {
    check("crossCopy.dependentsAcrossCopies == independent", cc.dependentsAcrossCopies === independent, `declared ${cc.dependentsAcrossCopies} vs independent ${independent}`)
    check("crossCopy.dependentsOnOtherCopies == across - picked", cc.dependentsOnOtherCopies === Math.max(0, cc.dependentsAcrossCopies - cc.pickedDependents))
    check("pickedDependents >= answered direct", cc.pickedDependents >= (s.directCount ?? 0), `${cc.pickedDependents} vs ${s.directCount}`)
    check("declaration text states the two numbers", cc.declaration === null || (cc.declaration.includes(String(cc.pickedDependents)) && cc.declaration.includes(String(cc.dependentsOnOtherCopies))))
  } else { console.log("  (crossCopy null)") }
}
db.close()
console.log(fail === 0 ? "\nIMP-003: GREEN (declaration present and the numbers agree)" : `\nIMP-003: RED (${fail} failures)`)
process.exitCode = fail === 0 ? 0 : 1
