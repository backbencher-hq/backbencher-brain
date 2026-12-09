// validation/tools/bb_annotations/work/probe-deep2.ts — exploratory probe #2.
//
// Measures the cases probe-roundtrip.ts did not: the simple->qualified direction
// explicitly, the orphan projection (ANNT-003), the DECLARED CAP with more notes
// than maxLimit, cross-page determinism (the tool has no offset), member-vs-owner
// isolation, staleness after a source edit, and multi-language round trip.
//
// Run: BB_DATA_DIR=<ws> npx tsx validation/tools/bb_annotations/work/probe-deep2.ts
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const LANE = join(ROOT, "validation", "tools", "bb_annotations")
const DATA_DIR = join(LANE, "bbdata-deep2")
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

// ── 1. THE NAME-FORM DIRECTIONS, explicitly ────────────────────────────────
// A note written under the SIMPLE name must be found by the QUALIFIED name.
await raw("bb_annotate", { symbol: "render", body: "note written under the SIMPLE name render", toolIdentity: "probe-simple" })
const byQualified = await door({ symbol: "Widget.render" })
const bySimple = await door({ symbol: "render" })
show("read by QUALIFIED 'Widget.render' -> rows", (byQualified.parsed?.annotations ?? []).map((r: any) => r.symbol_name))
show("read by SIMPLE 'render' -> rows", (bySimple.parsed?.annotations ?? []).map((r: any) => r.symbol_name))
show("DOES the qualified read find the plain-name note?", (byQualified.parsed?.annotations ?? []).some((r: any) => r.symbol_name === "render"))

// A deeper qualified name: Container.run (class in gamma.ts).
await raw("bb_annotate", { symbol: "run", body: "note under simple run", toolIdentity: "probe-run" })
const byCR = await door({ symbol: "Container.run" })
show("read by 'Container.run' -> rows", (byCR.parsed?.annotations ?? []).map((r: any) => r.symbol_name))

// ── 2. MEMBER vs OWNER isolation (degree-2) ────────────────────────────────
const classRead = await door({ symbol: "Widget" })
show("read by OWNER class 'Widget' -> symbol_names", (classRead.parsed?.annotations ?? []).map((r: any) => r.symbol_name))
show("does the OWNER read absorb a MEMBER note?", (classRead.parsed?.annotations ?? []).some((r: any) => r.symbol_name === "Widget.render" || r.symbol_name === "render"))

// ── 3. ORPHAN projection — ANNT-003 ────────────────────────────────────────
// Annotate a symbol, then remove it from source and re-index.
await raw("bb_annotate", { symbol: "ONLY_GAMMA", body: "note whose symbol will be deleted", toolIdentity: "probe-orphan" })
const beforeDelete = await door({ symbol: "ONLY_GAMMA" })
show("before delete: per-symbol read symbolIndexed", beforeDelete.parsed?.symbolIndexed)
const gammaPath = join(FIXTURE, "src", "gamma.ts")
const originalGamma = readFileSync(gammaPath, "utf8")
writeFileSync(gammaPath, originalGamma.replace("export const ONLY_GAMMA = \"gamma\"\n", ""))
await (indexProjectParallel as any)(projectId, FIXTURE, {})
const afterDelete = await door({ symbol: "ONLY_GAMMA" })
show("AFTER delete: per-symbol read", { count: afterDelete.parsed?.count, symbolIndexed: afterDelete.parsed?.symbolIndexed, rows: (afterDelete.parsed?.annotations ?? []).map((r: any) => r.symbol_name) })
const projectWide = await door({ limit: 200 })
const orphanRows = (projectWide.parsed?.annotations ?? []).filter((r: any) => r.symbol_name === "ONLY_GAMMA")
show("AFTER delete: PROJECT-WIDE listing row for the orphan (ANNT-003)", orphanRows)
show("AFTER delete: does ANY project-wide row carry symbolIndexed?", (projectWide.parsed?.annotations ?? []).some((r: any) => "symbolIndexed" in r))
writeFileSync(gammaPath, originalGamma)
await (indexProjectParallel as any)(projectId, FIXTURE, {})

// ── 4. THE DECLARED CAP: more notes than maxLimit ──────────────────────────
// 205 distinct synthetic locations -> the store holds more notes than one page.
for (let i = 0; i < 205; i++) {
  await raw("bb_annotate", { symbol: `Synthetic${String(i).padStart(3, "0")}`, body: `note ${i}`, toolIdentity: "probe-bulk" })
}
const atCap = await door({ limit: 200 })
show("at the DECLARED CAP (limit 200)", { count: atCap.parsed?.count, total: atCap.parsed?.totalCountIfKnown, truncated: atCap.parsed?.truncated, reason: atCap.parsed?.truncationReason })
const atCapDefault = await door({})
show("at DEFAULT limit 50", { count: atCapDefault.parsed?.count, total: atCapDefault.parsed?.totalCountIfKnown, truncated: atCapDefault.parsed?.truncated, reason: atCapDefault.parsed?.truncationReason })

// Cross-page determinism: the tool has NO offset, so re-reading the same page
// must return the same rows in the same order, or nothing is reproducible.
const pageA = (await door({ limit: 200 })).parsed?.annotations?.map((r: any) => r.id)
const pageB = (await door({ limit: 200 })).parsed?.annotations?.map((r: any) => r.id)
show("two reads of the same page identical (id order)?", JSON.stringify(pageA) === JSON.stringify(pageB))
show("page size vs declared total", { page: pageA?.length, total: (await door({ limit: 200 })).parsed?.totalCountIfKnown })

// ── 5. STALENESS: a note whose symbol FILE changed ─────────────────────────
await raw("bb_annotate", { symbol: "duplicate", path: "src/alpha.ts", body: "note on duplicate in alpha", toolIdentity: "probe-stale" })
const alphaPath = join(FIXTURE, "src", "alpha.ts")
const originalAlpha = readFileSync(alphaPath, "utf8")
writeFileSync(alphaPath, originalAlpha + "\n// appended comment, no symbol change\n")
// No reindex: the file on disk now differs from the indexed content.
const staleRead = await door({ symbol: "duplicate", path: "src/alpha.ts" })
show("read while the note's file changed on disk — any freshness field?", {
  keys: Object.keys(staleRead.parsed ?? {}),
  rowKeys: Object.keys((staleRead.parsed?.annotations ?? [{}])[0] ?? {}),
  count: staleRead.parsed?.count,
})
writeFileSync(alphaPath, originalAlpha)
await (indexProjectParallel as any)(projectId, FIXTURE, {})

// ── 6. MULTI-LANGUAGE round trip ───────────────────────────────────────────
const multiLang: Array<[string, string, string]> = [
  ["go", "ComputeTotal", "lib/thing.go"],
  ["python", "compute_total", "lib/util.py"],
  ["rust", "compute_total", "lib/thing.rs"],
  ["ts", "buildThing", "src/gamma.ts"],
]
const mlResults: any[] = []
for (const [lang, symbol, path] of multiLang) {
  const w = await raw("bb_annotate", { symbol, path, body: `${lang} note`, toolIdentity: `probe-${lang}` })
  const r = await door({ symbol, path })
  const row = (r.parsed?.annotations ?? []).find((x: any) => x.symbol_name === symbol && x.symbol_path === path)
  mlResults.push({ lang, symbol, stored: w.parsed?.stored, readBack: row !== undefined, bodySame: row?.body === `${lang} note`, toolSame: row?.tool_identity === `probe-${lang}`, authorSame: row?.author_class === "agent" })
}
show("MULTI-LANGUAGE round trip (4 arms)", mlResults)

// ── 7. READ IMMUTABILITY across all these calls ────────────────────────────
const dbPath = join(DATA_DIR, "projects", projectId, "brain.db")
show("store file present", { dbPath, exists: readSafe(dbPath) })
function readSafe(p: string) { try { return readFileSync(p).length } catch { return "MISSING" } }

console.log("\n== done")
