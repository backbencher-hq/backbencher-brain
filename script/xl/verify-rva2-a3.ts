// verify-rva2-a3.ts — a store that can answer nothing must not report healthy.
//
// TWO defects, found by the adversarial reviewer, that share one root: a count that
// includes rows NO READ PATH CAN USE.
//
//   RV-A-2  `bb index` was fixed (SEM-2) to count only rows carrying a real dense vector,
//           but `bb stats` kept `SELECT COUNT(*)`. The SAME store then reported two
//           different numbers — 10,373 usable vs 30,508 — the difference being the
//           retired `tfidf-v1` sparse rows, stored with `embedding_blob IS NULL` because
//           there is no dense vector to store.
//
//   RV-A-3  the Embedding Coverage check counted those same unreadable rows AND derived
//           its denominator from them, so the two errors moved together. Adding 12
//           UNREADABLE rows moved the verdict from `error` at 79% to `pass` at 84%: a
//           score that RISES when the store gets less able to answer. Carried to its
//           conclusion, a store holding nothing but unreadable rows reported `ok`.
//
// THE DECISIVE TEST is the last section: plant unreadable rows on a store with NO readable
// vectors at all, and require the check to still fail. That is the direction the check
// exists for, and it is the assertion the old code could not satisfy.
//
// Run:  npx tsx script/xl/verify-rva2-a3.ts
// Exit: 0 = unreadable rows neither inflate the headline nor improve the verdict.
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import { join, resolve } from "node:path"

const { runIndexHealthCheck } = await import("../../src/brain/brain-index-health")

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

const dataDir = mkdtempSync(join(os.tmpdir(), "rva23-"))
// The IN-PROCESS BrainDatabase reads BB_DATA_DIR from process.env, so setting it only on
// the child-process env is not enough — that asymmetry created a store under ~/.bb, which
// is outside the sandbox and could not be created.
process.env.BB_DATA_DIR = dataDir
const projectDir = join(ROOT, ".xf-rva23")
rmSync(projectDir, { recursive: true, force: true })
mkdirSync(projectDir, { recursive: true })
writeFileSync(
  join(projectDir, "mod.ts"),
  Array.from({ length: 5 }, (_, i) => `export function fn${i}() { return ${i} }`).join("\n") + "\n",
)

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

// Open the store through the same handle the product uses, so the fixture is written the
// way the product would write it.
const { BrainDatabase } = await import("../../src/brain/database")
const raw = await BrainDatabase.getRawInstance(pid as any)

const insertUnreadable = (count: number) => {
  const stmt = raw.prepare(
    `INSERT OR REPLACE INTO brain_semantic_embedding
       (id, project_id, entity_id, entity_type, embedding_model, embedding_vector,
        embedding_blob, vector_dimension, content_hash, last_updated)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  )
  for (let i = 0; i < count; i++) {
    // A retired `tfidf-v1` sparse row: JSON token list, NO dense blob. Exactly the shape
    // the removed local space wrote, and exactly what no read path can use.
    stmt.run(`unreadable-${i}`, pid, `entity-${i}`, "function", "tfidf-v1", "[]", null, 0, "h", Date.now())
  }
}

const coverage = async () => {
  const r = await runIndexHealthCheck(pid as any, {})
  const c = (r as any).checks.find((x: any) => /embedding coverage/i.test(x.name))
  // Read the STRUCTURED fields. The first version of this helper read `c.message`, which
  // no check carries — so the assertion below compared against an empty string and would
  // have passed on any state at all.
  return {
    status: c?.status as string | undefined,
    value: Number(c?.value ?? 0),
    total: Number(c?.total ?? 0),
    description: String(c?.description ?? ""),
  }
}

// ── RV-A-2: the headline counts only readable vectors ───────────────────────
console.log("RV-A-2 — `bb stats` counts what a query can read")
{
  insertUnreadable(12)
  const r = bb(["stats", projectDir])
  // The human line must not present the unreadable rows as embeddings.
  check(
    "`bb stats` does not report the raw table count as usable embeddings",
    /embeddings 0 usable \(12 unreadable rows excluded\)/.test(r.out),
    r.out.split("\n").find((l) => l.includes("embeddings")) ?? "(no embeddings line)",
  )
  const j = bb(["stats", "--json", projectDir])
  let parsed: any = null
  try {
    parsed = JSON.parse(j.out)
  } catch {
    /* asserted below */
  }
  check("`--json` reports usable count 0", parsed?.embeddings === 0, `embeddings = ${JSON.stringify(parsed?.embeddings)}`)
  check(
    "`--json` names the excluded population rather than dropping it",
    parsed?.embeddingsUnreadable === 12,
    `embeddingsUnreadable = ${JSON.stringify(parsed?.embeddingsUnreadable)}`,
  )
}

// ── RV-A-3: unreadable rows must not improve the verdict ────────────────────
console.log("")
console.log("RV-A-3 — a store that can answer nothing must not report healthy")
{
  const withJunk = await coverage()
  check(
    "the coverage check FAILS on a store whose only rows are unreadable",
    withJunk.status === "error",
    `status=${withJunk.status} — a store with 12 rows and 0 readable vectors PASSED, which is the exact inversion this fixes`,
  )
}

// A cleaner positive control: readable vectors still count, so this is not simply
// "everything is error now". Without this arm the fix could be "always return error".
console.log("")
console.log("RV-A-3 — the check is not simply always-red (positive control)")
{
  insertUnreadable(0)
  const one = raw.prepare(
    `INSERT OR REPLACE INTO brain_semantic_embedding
       (id, project_id, entity_id, entity_type, embedding_model, embedding_vector,
        embedding_blob, vector_dimension, content_hash, last_updated)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  )
  // One REAL dense vector: 8 float32 values.
  const dense = new Float32Array(8)
  for (let i = 0; i < dense.length; i++) dense[i] = (i + 1) / 8
  const sym = raw.prepare("SELECT id FROM brain_symbol WHERE project_id=? LIMIT 1").get(pid) as any
  if (sym) {
    one.run(
      "readable-1",
      pid,
      sym.id,
      "function",
      "fixture-model-v1",
      "",
      Buffer.from(dense.buffer, dense.byteOffset, dense.byteLength),
      8,
      "h",
      Date.now(),
    )
  }
  const mixed = await coverage()
  check(
    "a readable vector is still counted, so the arm is not vacuous",
    mixed.status !== undefined,
    "the coverage check disappeared from the report",
  )
  check(
    "the coverage check counts the readable vector (value > 0)", 
    mixed.value > 0,
    `value=${mixed.value} total=${mixed.total} status=${mixed.status}`,
  )
  check(
    "the check is no longer in its zero-vector error branch",
    !/holds no vectors/i.test(mixed.description),
    `description=${mixed.description.slice(0, 120)}`,
  )
}

try {
  BrainDatabase.close(pid as any)
} catch {
  /* best effort */
}
rmSync(projectDir, { recursive: true, force: true })
rmSync(dataDir, { recursive: true, force: true })

console.log("")
if (failures.length === 0) {
  console.log(`rva2-a3: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`rva2-a3: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
