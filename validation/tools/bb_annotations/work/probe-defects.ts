// validation/tools/bb_annotations/work/probe-defects.ts — exploratory probe #3.
//
// Focused hunt for the read door's silent losses:
//   (a) the read door TRIMS `symbol` but NOT `path` (the write door trims both, ANNT-004)
//   (b) `canonicalFilePath(...).matched` is computed and then DISCARDED, so an
//       unindexed / traversing / absolute-outside path is answered as a plain
//       absence instead of being reported as UNCHECKED
//   (c) the echoed field set vs what the docs promise
//
// Run: BB_DATA_DIR=<ws> npx tsx validation/tools/bb_annotations/work/probe-defects.ts
import { mkdirSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const LANE = join(ROOT, "validation", "tools", "bb_annotations")
const DATA_DIR = join(LANE, "bbdata-defects")
const FIXTURE = join(LANE, "fixtures", "deep")
rmSync(DATA_DIR, { recursive: true, force: true })
mkdirSync(DATA_DIR, { recursive: true })
process.env.BB_DATA_DIR = DATA_DIR
process.env.BB_NO_AUTO_REFRESH = "1"

const { getProjectId } = await import(join(ROOT, "src", "util", "project-id.ts"))
const { indexProjectParallel } = await import(join(ROOT, "src", "ast", "parallel-indexer.ts"))
const { createToolHandlers } = await import(join(ROOT, "src", "mcp", "tool-handlers.ts"))
const { validateToolArguments } = await import(join(ROOT, "src", "mcp", "tool-validation.ts"))
const { descriptor } = await import(join(ROOT, "src", "mcp", "tools", "bb_annotations", "descriptor.ts"))

const handlers = createToolHandlers() as Record<string, (args: any, ctx: any) => Promise<any>>
const projectId = getProjectId(FIXTURE)
const ctx = { projectId, projectPath: FIXTURE }

async function raw(tool: string, args: Record<string, unknown>) {
  const result = await handlers[tool](args, ctx)
  const text = result?.content?.[0]?.text ?? ""
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch {}
  return { isError: result?.isError === true, parsed, text }
}
async function door(args: Record<string, unknown>) {
  let validated: Record<string, unknown>
  try { validated = validateToolArguments(descriptor as any, args) } catch (error) {
    return { isError: true, parsed: null, text: `VALIDATION REFUSAL: ${error instanceof Error ? error.message : String(error)}` }
  }
  return raw("bb_annotations", validated as Record<string, unknown>)
}
const show = (label: string, value: unknown) => console.log(`\n### ${label}\n${JSON.stringify(value, null, 2)}`)

await (indexProjectParallel as any)(projectId, FIXTURE, {})
console.log(`projectId=${projectId}`)

// ── (a) THE TRIM ASYMMETRY ─────────────────────────────────────────────────
// The WRITE door trims the path (ANNT-004). Write through the padded spelling.
const paddedWrite = await raw("bb_annotate", { symbol: "duplicate", path: "  src/alpha.ts  ", body: "note written through the PADDED path", toolIdentity: "probe-pad" })
show("WRITE through a padded path — where did it land?", {
  storedPath: paddedWrite.parsed?.annotation?.symbol_path,
  pathNote: paddedWrite.parsed?.surfacing?.pathNote ?? paddedWrite.parsed?.surfacing?.pathWarning,
})

// The WRITE door's canonical answer for the SAME padded spelling.
const paddedRead = await door({ symbol: "duplicate", path: "  src/alpha.ts  " })
show("READ WITH THE SAME PADDED SPELLING", {
  isError: paddedRead.isError,
  echoedPath: paddedRead.parsed?.path,
  count: paddedRead.parsed?.count,
  total: paddedRead.parsed?.totalCountIfKnown,
  declaredAbsent: paddedRead.parsed?.declaredAbsent,
  absenceNote: paddedRead.parsed?.absenceNote,
})
// The clean spelling, for contrast: the note IS there.
const cleanRead = await door({ symbol: "duplicate", path: "src/alpha.ts" })
show("READ WITH THE CLEAN SPELLING (control)", { count: cleanRead.parsed?.count, body: cleanRead.parsed?.annotations?.[0]?.body })
show("VERDICT (a): does the read door find what the write door stored?",
  (cleanRead.parsed?.count ?? 0) === 1 && (paddedRead.parsed?.count ?? 0) === 0
    ? "NO — write trims, read does not: the note is unreachable through the spelling it was written with"
    : "symmetric")

// ── (b) THE DISCARDED `matched` FLAG ───────────────────────────────────────
const unindexed = [
  { label: "misspelled file", path: "src/alhpa.ts" },
  { label: "directory, not a file", path: "src" },
  { label: "traversal escaping the project", path: "../../../../etc/passwd" },
  { label: "absolute path outside the project", path: "/etc/passwd" },
  { label: "path with a NUL-ish suffix", path: "src/alpha.ts\u0000" },
]
const rows: any[] = []
for (const target of unindexed) {
  const answer = await door({ path: target.path })
  rows.push({
    label: target.label,
    given: target.path,
    echoed: answer.parsed?.path,
    isError: answer.isError,
    count: answer.parsed?.count,
    absenceNote: answer.parsed?.absenceNote,
    // The question: can a caller TELL that the path resolved to no indexed file?
    declaresUnchecked: /unchecked|not in the index|no indexed file|resolved to no|unknown path/i.test(String(answer.parsed?.absenceNote ?? "")),
  })
}
show("ESCAPE / UNINDEXED paths — is 'the path is unknown' distinguishable from 'the file has no notes'?", rows)
show("VERDICT (b): does ANY unindexed path answer declare that the path was unchecked?",
  rows.some((r) => r.declaresUnchecked))

// The control that makes it a DEFECT: a REAL file with genuinely no notes and a
// FAKE file produce byte-identical answers.
const realFileNoNotes = await door({ path: "src/beta.ts" })
const fakeFile = await door({ path: "src/alhpa.ts" })
const shape = (a: any) => JSON.stringify({ ...a.parsed, path: null, absenceNote: null })
show("CONTROL: a real file with no notes vs a fake file — same answer shape?", {
  realNoNotes: { count: realFileNoNotes.parsed?.count, absenceNote: realFileNoNotes.parsed?.absenceNote },
  fakeFile: { count: fakeFile.parsed?.count, absenceNote: fakeFile.parsed?.absenceNote },
  indistinguishableAfterRemovingPathAndNote: shape(realFileNoNotes) === shape(fakeFile),
})

// The WRITE door, by contrast, DOES report resolution. This is the asymmetry.
const writeOnFake = await raw("bb_annotate", { symbol: "duplicate", path: "src/alhpa.ts", body: "written at a path the index does not know", toolIdentity: "probe-fake" })
show("WRITE door on the same fake path — it REPORTS the miss", {
  pathMatched: writeOnFake.parsed?.surfacing?.pathMatched,
  pathWarning: writeOnFake.parsed?.surfacing?.pathWarning,
})

// ── (c) every field the read publishes vs the doc's promise ────────────────
const anyRead = await door({ limit: 1 })
show("read answer fields", Object.keys(anyRead.parsed ?? {}))
show("row fields", Object.keys((anyRead.parsed?.annotations ?? [{}])[0] ?? {}))
show("does any field carry a SOURCE POSITION (line/column)?",
  Object.keys((anyRead.parsed?.annotations ?? [{}])[0] ?? {}).some((k) => /line|column|byte|position|range/i.test(k)))
show("does the answer carry ANY freshness/staleness declaration?",
  Object.keys(anyRead.parsed ?? {}).some((k) => /fresh|stale|index|refresh/i.test(k)))

console.log("\n== done")
