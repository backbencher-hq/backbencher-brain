// verify-sc1-snippets.mts — proves a word inside a literal initialiser is reachable.
//
// SC-1: `source_text` covered 20.4% of symbols, and the exclusion was argued on the grounds
// that a name-only declaration's body adds rows and no recall. That argument is right for
// 167,684 scalar declarations and WRONG for the ones whose initialiser is a literal
// collection of strings. `PY_STDLIB` is a `constant` whose body is ~45 python module names.
// Those names ARE the fact, and before this fix a word inside one was unreachable from every
// retrieval path, because the content search has no field that can see into an unstored
// initialiser.
//
// The review's four tokens were verified present in `src/` at HEAD and each returned ZERO
// rows from the exact content predicate: `CompletableFuture`, `itertools`, `plaintext`,
// `tree-sitter-matlab.wasm`. This file re-runs that test in both directions:
//
//   1. a literal string collection DOES store its body, and its words ARE findable;
//   2. a SCALAR initialiser still does NOT — because the reason for excluding 167k of them
//      has not changed, and a fix that stores every constant would trade a real gap for a
//      real dilution of the ranking that reads these bodies.
//
// Arm 2 is what makes this discriminating: "store more bodies" is not the fix, it is the
// removal of the rule.
//
// Run:  npx tsx script/xl/verify-sc1-snippets.mts
// Exit: 0 = literal collections are reachable and scalars stay excluded; 1 = otherwise.
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const { isolateDataDir, projectIdFor, rawDb } = await import("../../test/indexing-lifecycle/harness")
const { indexProjectParallel } = await import("../../src/ast/parallel-indexer")
const { isLiteralStringCollection, carriesSnippet } = await import("../../src/ast/pool-worker")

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

// ── The shape classifier, on its own ────────────────────────────────────────
console.log("the shape test separates a collection from a scalar")
{
  check(
    "a Set([...]) of strings is a literal collection",
    isLiteralStringCollection(`new Set([\n  "os", "sys", "itertools",\n])`),
  )
  check(
    "an array of strings is a literal collection",
    isLiteralStringCollection(`["react", "vue", "svelte"]`),
  )
  check(
    "a scalar number is NOT a literal collection",
    !isLiteralStringCollection("64"),
  )
  check(
    "a scalar string is NOT a literal collection (one quoted span, not two)",
    !isLiteralStringCollection(`"production"`),
  )
  check(
    "an empty Set is NOT a literal collection",
    !isLiteralStringCollection(`new Set([])`),
  )
  check(
    "`carriesSnippet` admits a name-only kind when the body is a collection",
    carriesSnippet("constant", "typescript", `new Set(["itertools", "plaintext"])`),
  )
  check(
    "`carriesSnippet` still refuses a name-only kind for a scalar body",
    !carriesSnippet("constant", "typescript", "64"),
  )
}

// ── End to end on a real index ───────────────────────────────────────────────
const ROOT_DIR = resolve(import.meta.dirname, "..", "..")
const dataDir = isolateDataDir("sc1")
const work = join(ROOT_DIR, ".xf-sc1")
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

writeFileSync(
  join(work, "constants.ts"),
  [
    "export const PY_STDLIB = new Set([",
    '  "os", "sys", "io", "json", "itertools", "plaintext", "pathlib",',
    "])",
    "",
    "export const MAX_INDEXING_ERRORS = 64",
    "",
    'export const FRAMEWORKS = ["react", "vue", "svelte", "CompletableFuture"]',
    "",
    "export function useIt(): number {",
    "  return MAX_INDEXING_ERRORS",
    "}",
    "",
  ].join("\n"),
)

const projectId = await projectIdFor(work)
await indexProjectParallel(projectId, work, {})
const db = await rawDb(projectId)

const snippetOf = (name: string) => {
  const row = db
    .prepare("SELECT source_text AS t FROM brain_symbol WHERE project_id = ? AND name = ? LIMIT 1")
    .get(projectId, name) as { t: string | null } | undefined
  return row?.t ?? null
}
const findable = (token: string) =>
  Number(
    (
      db
        .prepare("SELECT COUNT(*) AS n FROM brain_symbol WHERE project_id = ? AND source_text LIKE ?")
        .get(projectId, `%${token}%`) as { n: number }
    ).n,
  )

console.log("")
console.log("SC-1 — a word inside a literal initialiser is reachable")
{
  check(
    "a literal-collection constant stores its body",
    snippetOf("PY_STDLIB") !== null,
    "source_text is NULL — the words are unreachable again",
  )
  check(
    "a literal-collection array constant stores its body",
    snippetOf("FRAMEWORKS") !== null,
    "source_text is NULL",
  )
  for (const token of ["itertools", "plaintext", "CompletableFuture"]) {
    check(
      `the token "${token}" is now findable by the content predicate`,
      findable(token) >= 1,
      `0 rows — this is exactly the SC-1 measurement that failed before the fix`,
    )
  }
}

console.log("")
console.log("the 167k-row argument still holds — a scalar body is still not stored")
{
  check(
    "a scalar constant stores NO body",
    snippetOf("MAX_INDEXING_ERRORS") === null,
    "source_text is set — the exclusion was removed rather than scoped",
  )
  // The assertion must be scoped to the CONSTANT, not to the whole corpus: `useIt` is a
  // function whose body legitimately contains `MAX_INDEXING_ERRORS`, so a corpus-wide count
  // finds it regardless of whether the constant stored a body. Comparing the two counts is
  // what actually distinguishes "the constant leaked" from "the function quotes it".
  const scalarConstantStored = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM brain_symbol
            WHERE project_id = ? AND symbol_type = 'constant' AND name = 'MAX_INDEXING_ERRORS'
              AND source_text IS NOT NULL`,
        )
        .get(projectId) as { n: number }
    ).n,
  )
  check(
    "the scalar CONSTANT itself carries no body (the 167k exclusion is unchanged)",
    scalarConstantStored === 0,
    "the scalar constant stored a body — the exclusion was removed rather than scoped",
  )
}

db.close()
rmSync(work, { recursive: true, force: true })

console.log("")
if (failures.length === 0) {
  console.log(`sc1-snippets: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`sc1-snippets: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
