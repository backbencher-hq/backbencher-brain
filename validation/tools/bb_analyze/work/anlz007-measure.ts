// anlz007-measure.ts — how many REAL test links does validateTestLink reject
// because it has no same-file reachability arm?
//
// The fixture that fails is a test file declaring a class AND testing it in the
// same file. `validateTestLink` computes reachability as
//   (sameDirectory && PACKAGE_DIRECTORY_LANGUAGES.has(language)) || reachableByImport
// — i.e. for a file-scoped language (ts/js/py/dart/rs…) a reference to a symbol
// in the SAME FILE is "unreachable" unless the file imports itself.
//
// This measures that population directly from a real index, by language, so the
// severity is a number rather than an opinion.
//
// Usage: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_analyze/work/anlz007-measure.ts <projectId>

import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const pid = (process.argv[2] ?? "7baab08fedaf7aa67a927f3908243a282e890c15") as string

const { BrainDatabase } = await import(path.join(ROOT, "src/brain/database.ts"))
const { validateTestLink } = await import(path.join(ROOT, "src/intelligence/testing/test-intel.ts"))
const db: any = await BrainDatabase.getRawInstance(pid as any)

const testFiles = new Set(
  (db.prepare("SELECT relative_path AS rel FROM brain_file WHERE project_id=? AND COALESCE(is_test_file,0)=1").all(pid) as any[]).map(
    (r) => r.rel,
  ),
)
console.log(`project ${pid}: ${testFiles.size} test file(s)`)

// Every row whose SOURCE symbol lives in a test file and which the classifier
// could name (calls/instantiates/references/uses/extends/implements/imports).
const rows = db
  .prepare(
    `SELECT r.relationship_type AS rel, r.metadata AS metadata,
            sf.relative_path AS testFile, sf.language AS testLang,
            ts.name AS targetName, tf.relative_path AS targetFile
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file   sf ON sf.id = ss.file_id
       JOIN brain_symbol ts ON ts.id = r.target_symbol_id
       JOIN brain_file   tf ON tf.id = ts.file_id
      WHERE r.project_id = ?
        AND COALESCE(sf.is_test_file,0) = 1
        AND r.relationship_type IN ('calls','instantiates','references','uses','extends','implements','imports')`,
  )
  .all(pid) as any[]

console.log(`candidate test-sourced rows: ${rows.length}`)

const importsByFile = new Map<string, string[]>()
for (const r of db
  .prepare(
    `SELECT f.relative_path AS file, COALESCE(i.import_path,'') AS target
       FROM brain_file f JOIN brain_import i ON i.file_id=f.id AND i.project_id=f.project_id
      WHERE f.project_id=? AND COALESCE(f.is_test_file,0)=1`,
  )
  .all(pid) as any[]) {
  if (!r.target) continue
  const a = importsByFile.get(r.file) ?? []
  a.push(r.target)
  importsByFile.set(r.file, a)
}

const byLang: Record<string, { total: number; ok: number; sameFileRejected: number; otherRejected: number }> = {}
const reasons: Record<string, number> = {}
let sameFileRejectedTotal = 0
let rejectedTotal = 0
let okTotal = 0
const examples: string[] = []

for (const r of rows) {
  const lang = String(r.testLang ?? "").toLowerCase()
  const b = (byLang[lang] ??= { total: 0, ok: 0, sameFileRejected: 0, otherRejected: 0 })
  b.total++
  let metadata: Record<string, unknown> | null = null
  if (r.metadata) {
    try {
      metadata = JSON.parse(r.metadata) as Record<string, unknown>
    } catch {
      metadata = null
    }
  }
  const verdict = validateTestLink({
    relationshipType: r.rel,
    targetExternal: r.targetName,
    targetName: r.targetName,
    targetFile: r.targetFile,
    testFile: r.testFile,
    language: r.testLang,
    metadata,
    testImports: importsByFile.get(r.testFile) ?? [],
  })
  if (verdict.ok) {
    okTotal++
    b.ok++
    continue
  }
  rejectedTotal++
  reasons[verdict.reason] = (reasons[verdict.reason] ?? 0) + 1
  if (r.testFile === r.targetFile) {
    sameFileRejectedTotal++
    b.sameFileRejected++
    if (examples.length < 12) examples.push(`${r.rel} ${r.testFile} :: ${r.targetName} (${verdict.reason}, lang=${lang})`)
  } else {
    b.otherRejected++
  }
}

console.log(`\nACCEPTED ${okTotal}   REJECTED ${rejectedTotal}`)
console.log(`\nrejection reasons:`)
for (const [k, v] of Object.entries(reasons).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${v}`)
console.log(`\nSAME-FILE rejections (test file === target file) = ${sameFileRejectedTotal}`)
console.log(`  these are references to a declaration in the SAME FILE, which no language needs an import for:\n`)
for (const e of examples) console.log(`    ${e}`)

console.log(`\nby language (total / ok / sameFileRejected / otherRejected):`)
for (const [k, v] of Object.entries(byLang).sort((a, b) => b[1].total - a[1].total)) {
  console.log(`  ${k.padEnd(14)} ${String(v.total).padStart(6)} / ${String(v.ok).padStart(6)} / ${String(v.sameFileRejected).padStart(6)} / ${String(v.otherRejected).padStart(6)}`)
}

// Which of the same-file rejections are `calls` — the ones testImpact publishes
// as DIRECT tests, i.e. the lie that says "your change is safe".
const sameFileCalls = rows.filter((r) => {
  if (r.testFile !== r.targetFile) return false
  if (r.rel !== "calls" && r.rel !== "instantiates") return false
  let metadata: Record<string, unknown> | null = null
  if (r.metadata) {
    try {
      metadata = JSON.parse(r.metadata) as Record<string, unknown>
    } catch {
      metadata = null
    }
  }
  return !validateTestLink({
    relationshipType: r.rel,
    targetExternal: r.targetName,
    targetName: r.targetName,
    targetFile: r.targetFile,
    testFile: r.testFile,
    language: r.testLang,
    metadata,
    testImports: importsByFile.get(r.testFile) ?? [],
  }).ok
})
console.log(`\nSAME-FILE direct-call rows falsely rejected = ${sameFileCalls.length}`)
console.log(`  (each one is a test that demonstrably CALLS the target and is published as 'no test exercises this')`)
