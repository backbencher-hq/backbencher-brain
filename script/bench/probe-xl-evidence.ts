// READ-ONLY probe: what `applyCrossLanguageEvidence` WOULD write on a project.
//
// It imports the real predicate helper (`resolveSpecifierCandidates`) rather than
// restating it, so the number it reports is the number the phase would produce —
// the defect this avoids is `script/perf/verify-scaling-linear.ts` measuring a
// replica of the plan it was supposed to guard.
//
//   npx tsx script/bench/probe-xl-evidence.ts <projectId>
import { BrainDatabase } from "../../src/brain/database"
import { resolveSpecifierCandidates } from "../../src/ast/cross-language-evidence"

const projectId = process.argv[2]
if (!projectId) {
  console.error("usage: probe-xl-evidence.ts <projectId>")
  process.exit(1)
}

const raw = await BrainDatabase.getRawInstance(projectId as any)

// The language-family expression, in one place.
const fam = (alias: string) =>
  `CASE lower(${alias}.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript' WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript' WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript' ELSE lower(${alias}.language) END`

const conflicts = raw
  .prepare(
    `SELECT COUNT(*) c FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
       JOIN brain_symbol ts ON ts.id=r.target_symbol_id JOIN brain_file tf ON tf.id=ts.file_id
      WHERE r.project_id=? AND COALESCE(sf.language,'')<>'' AND COALESCE(tf.language,'')<>''
        AND ${fam("sf")} <> ${fam("tf")}`,
  )
  .get(projectId) as { c: number }

const candidates = raw
  .prepare(
    `SELECT r.id AS relId, ss.file_id AS sourceFileId, sf.relative_path AS sourceRelPath,
            ts.file_id AS targetFileId, tf.relative_path AS targetRelPath,
            sf.language AS sl, tf.language AS tl, r.relationship_type AS rt
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
       JOIN brain_symbol ts ON ts.id=r.target_symbol_id JOIN brain_file tf ON tf.id=ts.file_id
      WHERE r.project_id=? AND COALESCE(sf.language,'')<>'' AND COALESCE(tf.language,'')<>''
        AND ${fam("sf")} <> ${fam("tf")}`,
  )
  .all(projectId) as Array<any>

const files = raw.prepare(`SELECT id, relative_path FROM brain_file WHERE project_id=?`).all(projectId) as Array<any>
const idByRel = new Map<string, string>(files.map((f) => [f.relative_path, f.id]))
const importsByFile = new Map<string, string[]>()
for (const f of files) {
  importsByFile.set(
    f.id,
    (raw.prepare(`SELECT import_path p FROM brain_import WHERE file_id=?`).all(f.id) as any[])
      .map((r) => r.p)
      .filter((p: any) => typeof p === "string" && p.length > 0),
  )
}

const namedCache = new Map<string, Set<string>>()
const namedBy = (fileId: string, rel: string): Set<string> => {
  const hit = namedCache.get(fileId)
  if (hit) return hit
  const out = new Set<string>()
  for (const spec of importsByFile.get(fileId) ?? []) {
    for (const cand of resolveSpecifierCandidates(spec, rel)) {
      const id = idByRel.get(cand)
      if (id) out.add(id)
    }
  }
  namedCache.set(fileId, out)
  return out
}

const buckets = new Map<string, number>()
const samples: any[] = []
for (const c of candidates) {
  const named = namedBy(c.sourceFileId, c.sourceRelPath)
  if (!named.has(c.targetFileId)) continue
  const key = `${c.sl}->${c.tl}|${c.rt}`
  buckets.set(key, (buckets.get(key) ?? 0) + 1)
  if (samples.length < 15) samples.push({ rel: c.relId, pair: `${c.sl}->${c.tl}`, type: c.rt, target: c.targetRelPath })
}

// Declared-mechanism arms.
const declared = raw
  .prepare(
    `SELECT COUNT(*) c FROM brain_relationship r
      WHERE r.project_id=? AND r.target_symbol_id IS NOT NULL
        AND (json_extract(r.metadata,'$.ffi')=1 OR json_extract(r.metadata,'$.generatedFrom') IS NOT NULL
             OR lower(COALESCE(json_extract(r.metadata,'$.bridgeMechanism'),'')) IN ('ffi','subprocess','http-contract','generated-code'))`,
  )
  .get(projectId) as { c: number }

// Sourceless file-level edges (ledger D5) — cannot participate in ANY language derivation.
const sourceless = raw
  .prepare(`SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND source_symbol_id IS NULL`)
  .get(projectId) as { c: number }

const total =
  [...buckets.values()].reduce((a, b) => a + b, 0) + Number(declared.c)

console.log(
  JSON.stringify(
    {
      projectId,
      languageFamilyConflicts: conflicts.c,
      wouldFlagImportPath: [...buckets.values()].reduce((a, b) => a + b, 0),
      importPathBuckets: Object.fromEntries([...buckets.entries()].sort((a, b) => b[1] - a[1])),
      importPathSamples: samples,
      declaredMechanismRows: declared.c,
      wouldFlagTotal: total,
      sourcelessEdges: sourceless.c,
    },
    null,
    2,
  ),
)
