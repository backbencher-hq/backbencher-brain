import Database from "better-sqlite3"

/**
 * WHAT DOMINATES GO'S by_design? A sample of 200 rows, classified by family.
 *
 * The lead's question: go has 137,996 by_design — the largest share relative to its size in the fleet.
 * If a family there is a mislabelled gap the way swift's 4,542 was, it is worth more than the rebind.
 *
 * The method: draw a deterministic 200-row sample ACROSS the by_design families in proportion to their
 * size, then read each row's construct + expression and decide whether the policy is TRUE of it.
 * "True" means the stated reason is a correct account of why no resolution exists; "suspect" means a
 * declaration the row could name DOES exist and the policy is standing in for a resolution.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/rb.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

// The by_design population (unbound, has a policy, not external).
const famRows = db
  .prepare(
    `SELECT json_extract(r.metadata,'$.bindingPolicy') pol, COUNT(*) n
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file  f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy') IS NOT NULL
      GROUP BY 1 ORDER BY 2 DESC`,
  )
  .all(pid) as any[]

const total = famRows.reduce((a, r) => a + Number(r.n), 0)
console.log(`GO by_design families (population ${total})`)
console.log("")

// Deterministic proportional sample of 200.
const SAMPLE = 200
const take = famRows.map((r) => ({
  pol: String(r.pol),
  n: Number(r.n),
  want: Math.max(1, Math.round((Number(r.n) / total) * SAMPLE)),
}))

const leafDeclCount = db.prepare(
  `SELECT COUNT(*) n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
    WHERE s.project_id = ? AND COALESCE(f.language,'')='go' AND s.name = ?`,
)

let sampled = 0
const suspects: Array<{ pol: string; leaf: string; decls: number; path: string; expr: string | null }> = []
const famVerdict = new Map<string, { sampled: number; resolvableNameExists: number }>()

for (const t of take) {
  const rows = db
    .prepare(
      `SELECT r.target_external leaf, f.relative_path path,
              COALESCE(json_extract(r.metadata,'$.callExpression'),
                       json_extract(r.metadata,'$.selectorText'),
                       json_extract(r.metadata,'$.qualifiedType'),
                       json_extract(r.metadata,'$.typeExpression')) expr
         FROM brain_relationship r
         JOIN brain_symbol s ON s.id = r.source_symbol_id
         JOIN brain_file  f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
          AND json_extract(r.metadata,'$.bindingPolicy') = ?
        LIMIT ?`,
    )
    .all(pid, t.pol, t.want) as any[]
  const v = famVerdict.get(t.pol) ?? { sampled: 0, resolvableNameExists: 0 }
  for (const r of rows) {
    sampled++
    v.sampled++
    const leaf = String(r.leaf ?? "")
    const decls = Number((leafDeclCount.get(pid, leaf) as any)?.n ?? 0)
    if (decls > 0) {
      v.resolvableNameExists++
      if (suspects.length < 25) suspects.push({ pol: t.pol, leaf, decls, path: String(r.path), expr: r.expr ?? null })
    }
  }
  famVerdict.set(t.pol, v)
}

console.log(`sampled ${sampled} rows, deterministic and proportional`)
console.log("")
console.log("  family                                            sampled  name-declared-in-project")
for (const [pol, v] of [...famVerdict.entries()].sort((a, b) => b[1].sampled - a[1].sampled)) {
  const pct = v.sampled ? ((v.resolvableNameExists / v.sampled) * 100).toFixed(0) : "-"
  console.log(`  ${pol.padEnd(48)} ${String(v.sampled).padStart(4)}     ${String(v.resolvableNameExists).padStart(4)} (${pct}%)`)
}
console.log("")
console.log("  ROWS WHOSE LEAF NAME IS DECLARED SOMEWHERE IN THE PROJECT")
console.log("  (a decl existing does NOT prove the policy wrong — but a high share is where to look):")
for (const s of suspects.slice(0, 20)) {
  console.log(`    ${s.pol.padEnd(42)} ${String(s.leaf).padEnd(24)} decls=${String(s.decls).padStart(3)} ${s.expr ?? ""}`)
}
db.close()
