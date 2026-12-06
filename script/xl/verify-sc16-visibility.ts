// verify-sc16-visibility.ts — a data format has no visibility modifier.
//
// SC-16 WAS MARKED FIXED AND WAS NOT. This file exists because its predecessor could not
// fail.
//
// The original fix changed `parallel-indexer.ts:5674` from `symbol.visibility || "public"`
// to `|| null`, and the gate grepped the five ANALYZER files for the literal
// `visibility: "public"`. Both were true. Neither measured the product:
//
//   · the fabricator that matters is in `pool-worker.ts` — `visibility: s.visibility ||
//     "public"` — which turns a parsed symbol into the record the INSERT reads. It stamped
//     the default BEFORE the indexer's `|| null` could see an absence, so the downstream fix
//     had nothing to correct;
//   · a grep over analyzer sources cannot observe a default applied in the worker, so the
//     gate stayed GREEN with the fabrication live.
//
// MEASURED at that HEAD on a fresh index: every symbol of a JSON file and a Markdown file
// carried `visibility='public'`. A data format has no modifiers — that value was invented.
//
// SO THIS TEST OBSERVES THE STORE, not the source. It indexes a fixture containing a
// non-code file AND a code file, and asserts:
//   1. non-code symbols carry NO visibility (the defect),
//   2. code symbols still carry their REAL visibility (the fix did not just delete a column),
//   3. a private symbol is still private — otherwise "no fabrication" could be satisfied by
//      writing NULL everywhere, which would destroy a fact rather than stop inventing one.
//
// Run:  npx tsx script/xl/verify-sc16-visibility.ts
// Exit: 0 = no invented visibility, and real visibility survives.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import { join, resolve } from "node:path"

const { indexProjectParallel } = await import("../../src/ast/parallel-indexer")
const { projectIdFor, rawDb } = await import("../../test/indexing-lifecycle/harness")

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

const dataDir = mkdtempSync(join(os.tmpdir(), "sc16-"))
process.env.BB_DATA_DIR = dataDir
const work = join(ROOT, ".xf-sc16")
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

// Non-code: no language in this file declares a visibility modifier.
writeFileSync(join(work, "data.json"), JSON.stringify({ name: "x", count: 1, nested: { a: 1 } }, null, 2))
writeFileSync(join(work, "doc.md"), "# Title\n\nSome prose.\n\n## Section\n\nMore prose.\n")
writeFileSync(join(work, "conf.yaml"), "key: value\nother: 2\n")
// Code: visibility is a REAL fact here and must survive.
writeFileSync(
  join(work, "code.ts"),
  ["export class Published { pub() { return 1 } }", "class Hidden { inner() { return 2 } }", ""].join("\n"),
)

const projectId = await projectIdFor(work)
await indexProjectParallel(projectId, work, {})
const db = await rawDb(projectId)

const rows = db
  .prepare(
    `SELECT f.relative_path AS path, s.name AS name, s.symbol_type AS kind, s.visibility AS vis
     FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
     WHERE s.project_id = ? ORDER BY f.relative_path, s.name`,
  )
  .all(projectId) as Array<{ path: string; name: string; kind: string; vis: string | null }>

check("the fixture indexed at least one symbol per file", rows.length >= 6, `only ${rows.length} symbols`)

// ── 1. NON-CODE: visibility must not be invented ────────────────────────────
console.log("")
console.log("SC-16 — a data format does not declare visibility")
const nonCode = rows.filter((r) => /\.(json|md|yaml)$/.test(r.path))
check("the fixture has non-code symbols to judge", nonCode.length > 0, "none found — the arm would be vacuous")
const fabricated = nonCode.filter((r) => r.vis !== null && r.vis !== "")
check(
  "no non-code symbol carries a visibility it could not have declared",
  fabricated.length === 0,
  fabricated.map((r) => `${r.path}:${r.name}=${JSON.stringify(r.vis)}`).join(", "),
)
const publishedAsPublic = nonCode.filter((r) => r.vis === "public")
check(
  "none is defaulted to 'public' (the original defect)",
  publishedAsPublic.length === 0,
  `${publishedAsPublic.length} symbol(s) of ${nonCode.length} stamped 'public' with no modifier in the file`,
)

// ── 2 & 3. CODE: real visibility survives ──────────────────────────────────
console.log("")
console.log("SC-16 — the fix stops inventing a fact; it must not delete a real one")
const code = rows.filter((r) => r.path.endsWith("code.ts"))
const published = code.find((r) => r.name === "Published")
const hidden = code.find((r) => r.name === "Hidden")
check("the exported class is stored", published !== undefined, "missing")
check(
  "an exported class still reports public",
  published?.vis === "public",
  `Published.visibility = ${JSON.stringify(published?.vis)}`,
)
check("the non-exported class is stored", hidden !== undefined, "missing")
check(
  "a non-exported class still reports its real visibility, not NULL",
  hidden?.vis !== null && hidden?.vis !== "" && hidden?.vis !== "public",
  `Hidden.visibility = ${JSON.stringify(hidden?.vis)} — a NULL here means the fix deleted a fact instead of stopping an invention`,
)

// ── The writer that the old gate could not see ─────────────────────────────
console.log("")
console.log("SC-16 — the gate must observe the STORE, because a source grep missed this")
{
  const src = (await import("node:fs")).readFileSync(join(ROOT, "src/ast/pool-worker.ts"), "utf8")
  const line = src.split("\n").find((l) => l.trim().startsWith("visibility:") && !l.trim().startsWith("visibility: s.visibility,"))
  check(
    "the worker no longer defaults visibility (the second write site)",
    !/visibility:\s*s\.visibility\s*\|\|/.test(src),
    `still defaults: ${line?.trim() ?? "(pattern not found)"}`,
  )
}

db.close()
rmSync(work, { recursive: true, force: true })
rmSync(dataDir, { recursive: true, force: true })

console.log("")
if (failures.length === 0) {
  console.log(`sc16-visibility: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`sc16-visibility: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
