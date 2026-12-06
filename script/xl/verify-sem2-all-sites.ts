// verify-sem2-all-sites.ts — the embedding count must test READABILITY at EVERY site.
//
// SEM-2 was marked FIXED and was only half fixed.
//
// The defect: `brain_semantic_embedding` holds retired `tfidf-v1` sparse rows, stored with
// `embedding_blob IS NULL` because there is no dense vector to store. No read path can use
// them. A count that includes them reports a coverage figure for a store that cannot answer.
//
// The first fix corrected `bb index` and `bb stats`. It did NOT correct:
//   · src/intelligence/health/health-provider.ts   — the `bb health` summary
//   · src/intelligence/search/semantic-search.ts   — `libraryCoverage`
//
// MEASURED before the second fix, on a store holding ONE indexed symbol and SIX unreadable
// rows and NO readable vector:
//
//     embeddings: 6 rows / 6 entities / 300% of symbols (library-wide, 6/2 across 1 space(s))
//
// A store that can answer nothing reported three times the symbol count in coverage. That is
// the same shape as RV-A-3 (a health check whose verdict IMPROVED as the store worsened), and
// it is the fifth "fix reached one of two sites" of this campaign.
//
// THIS TEST asserts the property at the CLI surface, because that is what a user reads — and
// it asserts BOTH directions, so "report zero always" cannot pass:
//   1. with ONLY unreadable rows, coverage must be 0 and must not exceed 100%;
//   2. with a REAL readable vector, the count must move off zero.
//
// Run:  npx tsx script/xl/verify-sem2-all-sites.ts
// Exit: 0 = no count includes an unreadable vector, and a readable one still counts.
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "..", "..")

let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++
    console.log(`  ok: ${label}`)
  } else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

const dataDir = mkdtempSync(join(os.tmpdir(), "sem2-"))
const projectDir = join(ROOT, ".xf-sem2")
rmSync(projectDir, { recursive: true, force: true })
mkdirSync(projectDir, { recursive: true })
// Two symbols, so "300% of symbols" was reachable: 6 unreadable rows / 2 symbols.
writeFileSync(join(projectDir, "mod.ts"), "export const alpha = 1\nexport const beta = 2\n")

const env = { ...process.env, BB_DATA_DIR: dataDir }
const bb = (args: string[]) => {
  try {
    return {
      code: 0,
      out: execFileSync(join(ROOT, "bin/bb"), args, {
        cwd: ROOT,
        env,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 300_000,
      }),
    }
  } catch (e: any) {
    return { code: typeof e.status === "number" ? e.status : 124, out: String(e.stdout ?? "") + String(e.stderr ?? "") }
  }
}

bb(["index", projectDir])
const projectsRoot = join(dataDir, "projects")
const pid = readdirSync(projectsRoot)[0]!
const dbPath = join(projectsRoot, pid, "brain.db")

const { BrainDatabase } = await import("../../src/brain/database")
process.env.BB_DATA_DIR = dataDir
const raw = await BrainDatabase.getRawInstance(pid as any)

const writeRows = (count: number, readable: boolean) => {
  const stmt = raw.prepare(
    `INSERT OR REPLACE INTO brain_semantic_embedding
       (id, project_id, entity_id, entity_type, embedding_model, embedding_vector,
        embedding_blob, vector_dimension, content_hash, last_updated)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  )
  const dense = new Float32Array(8)
  for (let i = 0; i < dense.length; i++) dense[i] = (i + 1) / 8
  for (let i = 0; i < count; i++) {
    stmt.run(
      `${readable ? "readable" : "unreadable"}-${i}`,
      pid,
      `entity-${i}`,
      "function",
      readable ? "fixture-model-v1" : "tfidf-v1",
      readable ? "" : "[]",
      readable ? Buffer.from(dense.buffer, dense.byteOffset, dense.byteLength) : null,
      readable ? 8 : 0,
      "h",
      Date.now(),
    )
  }
}

const healthLine = () => {
  const r = bb(["health", projectDir])
  return r.out.split("\n").find((l) => l.trimStart().startsWith("embeddings:")) ?? "(no embeddings line)"
}

// ── 1. ONLY unreadable rows ────────────────────────────────────────────────
console.log("SEM-2 — six unreadable rows on a two-symbol store, NO readable vector")
writeRows(6, false)
{
  const line = healthLine()
  const pct = /(\d+(?:\.\d+)?)% of symbols/.exec(line)
  const entities = /(\d+) entities/.exec(line)
  check("`bb health` reports a coverage figure", pct !== null, line.slice(0, 140))
  check(
    "coverage is 0%, not a number built from unreadable rows",
    pct !== null && Number(pct[1]) === 0,
    `line: ${line.slice(0, 140)} — a store with 0 readable vectors must not report coverage`,
  )
  check(
    "coverage never exceeds 100% (the 300% bug)",
    pct === null || Number(pct[1]) <= 100,
    `line: ${line.slice(0, 140)}`,
  )
  check("no entity is counted as embedded", entities !== null && Number(entities[1]) === 0, line.slice(0, 140))
}

// ── 2. A REAL readable vector must still count ─────────────────────────────
console.log("")
console.log("SEM-2 — the fix must not be 'always report zero'")
writeRows(2, true)
{
  const line = healthLine()
  const entities = /(\d+) entities/.exec(line)
  check(
    "a readable vector IS counted",
    entities !== null && Number(entities[1]) > 0,
    `line: ${line.slice(0, 140)} — writing the count off entirely would also pass the arm above`,
  )
}

// ── 3. The source sites: no count may omit the readability test ────────────
console.log("")
console.log("SEM-2 — every embedding count in the tree tests readability")
{
  const { readFileSync } = await import("node:fs")
  const files = [
    "src/intelligence/health/health-provider.ts",
    "src/intelligence/search/semantic-search.ts",
    "src/brain/brain-index-health.ts",
    // SEM-2 THIRD site — found by an independent verifier after the first two were fixed.
    // Keyless `bb doctor` reported "The index holds 30,508 vector(s)" on a store whose usable
    // population was 10,373: the overstatement SEM-2 claims is gone, resurrected elsewhere.
    "src/setup/doctor.ts",
  ]
  // A COUNT over the embedding table must be accompanied by the readability predicate on the
  // SAME statement. Matching the statement text rather than the file avoids flagging a count
  // that legitimately wants every row (e.g. reporting the unreadable population itself).
  for (const f of files) {
    const rawSrc = readFileSync(join(ROOT, f), "utf8")
    // Strip line/block comments first. A doc comment that QUOTES the defective shape (as
    // semantic-search.ts:317 does, explaining what the retired count used to be) is not a
    // query, and flagging it would train the reader to ignore this check.
    const src = rawSrc.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1")
    const offenders: string[] = []
    for (const m of src.matchAll(/(SELECT[^`"']*?(?:COUNT\(\*\)|COUNT\(DISTINCT[^)]*\))[^`"']*?FROM brain_semantic_embedding[^`"']*)/g)) {
      const sql = m[1]!
      if (!/embedding_blob IS NOT NULL/.test(sql) && !/embedding_blob IS NULL/.test(sql)) {
        offenders.push(sql.replace(/\s+/g, " ").slice(0, 120))
      }
    }
    check(
      `${f} — no embedding count omits the readability test`,
      offenders.length === 0,
      offenders.join(" || "),
    )
  }
}

raw.close()
rmSync(projectDir, { recursive: true, force: true })
rmSync(dataDir, { recursive: true, force: true })

console.log("")
if (failures.length === 0) {
  console.log(`sem2-all-sites: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`sem2-all-sites: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
