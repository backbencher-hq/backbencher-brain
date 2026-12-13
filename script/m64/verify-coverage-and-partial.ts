// script/m64/verify-coverage-and-partial.ts — round 2.
//
// Three of the round-1 fixes were made to code whose own gate had no coverage
// of the new claim, plus the two adversarial cases round 1 reasoned about and
// never probed. Each check below names the failure it rules out.
//
//  1. Embedding coverage: the numerator was COUNT(*) of embedding ROWS
//  reported as "N of M SYMBOLS", and the verdict was derived from a ratio
//  whose ceiling was set by which analyzers emit a snippet.
//  2. A half-built index: EMPTY_INDEX and the detached-refresh record both only
//  see an index that reached ZERO files, or a failure in THIS process.
//  3. Refresh concurrency: reasoned about in a comment, never probed.
//  4. Selection cost at scale: a known unbounded cost change, never sized.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { createServer } from "node:http"
import path from "node:path"
import { Harness } from "../m13/harness"
import { getProjectId } from "../../src/util/project-id"
import { indexProjectParallel, flushBackgroundEmbeddings } from "../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../src/brain/database"
import { runIndexHealthCheck, checkEmbeddingCoverage } from "../../src/brain/brain-index-health"
import { getUnifiedHealth, formatUnifiedHealth } from "../../src/intelligence/health/health-provider"
import { createToolHandlers } from "../../src/mcp/tool-handlers"
import { PUBLIC_TOOL_DESCRIPTORS } from "../../src/mcp/tool-registry"
import { selectSampleFiles, stableFileHash } from "../../src/brain/freshness"

const harness = new Harness({
  issue: "M64",
  code: "H64b",
  tool: "bb_health",
  title: "bb_health round 2: embedding coverage arithmetic, the half-built index, refresh concurrency, and selection cost at scale",
  layers: ["unit", "integration"],
  milestone: "M64",
  decisions: {
    embeddingCoverage: "measured over the population the embedder can act on (the symbol kinds that appear in the embedding table), counting DISTINCT entities",
    partialIndex: "indexed_files < total_files in brain_index_status is the one incompleteness signal that survives the writing process dying",
    concurrency: "refresh jobs are serialized per project; the record of a detached outcome is per project and replaced, not stacked",
    scale: "selection is O(files) in memory by design; sized here rather than assumed",
  },
  limitations: [
    "The multi-model case is proven by direct table manipulation, not by running a second embedding provider — the fixture cannot produce a second model without one.",
    "The concurrency checks are single-process. Cross-process serialization is the index lock's job (script/m43/verify-p1-index-lock.ts), not this gate's.",
  ],
})

// ── HLTH-009: the fixture SUPPLIES the embedding provider it needs ───────────
//
// This gate is about the embedding-coverage ARITHMETIC — "N of M symbols" was
// counting ROWS, a second model inflated the numerator, the denominator was
// unreachable. Every assertion below reads vectors. But the fixture indexed 30
// files and called `flushBackgroundEmbeddings()` hoping vectors would appear: on
// a host with no provider configured, ZERO rows are written, the very first row
// read comes back `undefined`, and the gate died at line 96 with
// `TypeError: Cannot read properties of undefined (reading 'entity_id')`.
//
// It was not a red check and it was not a green one — it was a CRASH, before the
// health assertions this lane owns ever ran, which is why the old `healthy`
// contract could rot here unnoticed. A crash is worse than a failure: a failure
// names a claim that is false, a crash names nothing.
//
// The fix is the one script/m13/verify-ask-honesty.ts already uses (ASK-008): a
// local, deterministic, OpenAI-compatible /embeddings endpoint. No network egress,
// no key, no provider account. It is configured BEFORE any index run so the rows
// are written with a model — configuring it late would leave the same empty table.
function stubVector(text: string): number[] {
  const v = new Array(8).fill(0.1)
  for (const ch of text.toLowerCase()) v[ch.charCodeAt(0) % 8] += 1
  const norm = Math.sqrt(v.reduce((a, b) => a + b * b, 0))
  return v.map((x) => x / norm)
}
const embeddingServer = createServer((req, res) => {
  if (req.url && req.url.endsWith("/embeddings") && req.method === "POST") {
    let body = ""
    req.on("data", (chunk) => (body += chunk))
    req.on("end", () => {
      try {
        const parsed = JSON.parse(body)
        const inputs = Array.isArray(parsed.input) ? parsed.input : [parsed.input]
        res.writeHead(200, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ model: parsed.model, data: inputs.map((t: string, index: number) => ({ embedding: stubVector(String(t)), index })), usage: { total_tokens: inputs.length } }))
      } catch (e: any) {
        res.writeHead(400)
        res.end(JSON.stringify({ error: e?.message ?? "bad request" }))
      }
    })
    return
  }
  res.writeHead(404)
  res.end("not found")
})
await new Promise<void>((resolve) => embeddingServer.listen(0, "127.0.0.1", resolve))
const stubPort = (embeddingServer.address() as any).port
process.env.BB_EMBEDDING_BASE_URL = `http://127.0.0.1:${stubPort}`
process.env.BB_EMBEDDING_API_KEY = "health-coverage-stub"
process.env.BB_EMBEDDING_MODEL = "health-coverage-stub-8d"
delete process.env.BB_EMBEDDING_DISABLED

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const text = (r: any) => r.content.map((c: any) => c.text).join("\n")

async function fixture(n: number, dirs = ["src"]) {
  const root = mkdtempSync(path.join(tmpdir(), "bb-h64b-"))
  for (const d of dirs) mkdirSync(path.join(root, d), { recursive: true })
  for (let i = 0; i < n; i++) writeFileSync(path.join(root, dirs[i % dirs.length], `f${String(i).padStart(4, "0")}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\n`)
  const pid = getProjectId(root)
  await indexProjectParallel(pid as any, root, {})
  // The embedding queue is BACKGROUND work: indexProjectParallel returns before
  // the vectors are written (measured: 0 rows immediately after it, 30 after
  // the flush). Every check below reads the embedding table, so without this the
  // gate asserted on a table that was still empty — the battery reported an
  // ERROR-severity "Embedding Coverage" and the coverage arithmetic was read off
  // zero vectors. This is a determinism fix, not a tolerance.
  await flushBackgroundEmbeddings()
  return { root, pid }
}
const drop = (root: string, pid: string) => {
  try { rmSync(path.dirname(BrainDatabase.getDbPath(pid as any)), { recursive: true, force: true }) } catch {}
  rmSync(root, { recursive: true, force: true })
}

// ══ 1. Embedding coverage: distinct entities, and a reachable denominator ══
// Before: `SELECT COUNT(*) FROM brain_semantic_embedding` -> "N of M symbols".
// Two defects in one line. A symbol embedded by two models is two ROWS, so the
// numerator is inflated by exactly the number of extra models; and the
// denominator is every symbol while the numerator only ever covers the kinds
// the embedder reaches, so a FULLY embedded index read as 22% and tripped the
// `pct < 50 => warn` line forever.
{
  const { root, pid } = await fixture(30)
  try {
    const raw = await BrainDatabase.getRawInstance(pid as any)
    const check = async () => (await runIndexHealthCheck(pid as any)).checks.find((c) => c.name === "Embedding Coverage")!

    const base = await check()
    const distinct = (raw.prepare("SELECT COUNT(DISTINCT entity_id) c FROM brain_semantic_embedding WHERE project_id=?").get(pid) as any).c
    const rows = (raw.prepare("SELECT COUNT(*) c FROM brain_semantic_embedding WHERE project_id=?").get(pid) as any).c
    harness.check("with one model, distinct entities == rows (so the two agree)", base.value === distinct, `check=${base.value} distinct=${distinct} rows=${rows}`)
    harness.check("it no longer claims to count ROWS as symbols", /Counts DISTINCT entities, not rows/.test(base.description), base.description.slice(0, 100))
    harness.negative("and no longer asserts 'N of M symbols'", !/of \d+ symbols have semantic embeddings/.test(base.description), base.description.slice(0, 120))
    harness.check("it names the kinds it actually embedded", /Kinds absent from the embedding table are never attempted/.test(base.description) && /\w+=\d+/.test(base.description), base.description.match(/\([\d.]+% of all \d+ symbols; [^)]*\)/)?.[0] ?? base.description.slice(0, 140))
    harness.check("and it still publishes the all-symbols share so nothing is hidden", /% of all \d+ symbols/.test(base.description), base.description.match(/[\d.]+% of all \d+ symbols/)?.[0] ?? "absent")

    // The decisive case: a SECOND model over the SAME entities. Pre-fix this
    // doubled the numerator and could carry a thin index over the warn line.
    const one = (await raw.prepare("SELECT id, entity_id, project_id, entity_type, embedding_model, embedding_vector, vector_dimension, content_hash, last_updated FROM brain_semantic_embedding WHERE project_id=? LIMIT 1").get(pid) as any)
    const ins = raw.prepare(`INSERT OR REPLACE INTO brain_semantic_embedding (id,project_id,entity_id,entity_type,embedding_model,embedding_vector,vector_dimension,content_hash,last_updated) VALUES (?,?,?,?,?,?,?,?,?)`)
    for (let i = 0; i < 5; i++) {
      ins.run(`second-model-${i}`, pid, one.entity_id, one.entity_type, "second-model-v1", one.embedding_vector, one.vector_dimension, `h${i}`, 1)
    }
    const afterRows = (raw.prepare("SELECT COUNT(*) c FROM brain_semantic_embedding WHERE project_id=?").get(pid) as any).c
    const afterDistinct = (raw.prepare("SELECT COUNT(DISTINCT entity_id) c FROM brain_semantic_embedding WHERE project_id=?").get(pid) as any).c
    const two = await check()
    harness.check("extra models add ROWS, not entities", afterRows > rows && afterDistinct === distinct, `rows ${rows}->${afterRows}, distinct ${distinct}->${afterDistinct}`)
    harness.check("and the coverage number does NOT move when only models are added", two.value === base.value, `value ${base.value} -> ${two.value} (pre-fix, COUNT(*) would have risen to ${afterRows} and reported ${Math.round((afterRows / two.total) * 100)}% instead of ${Math.round((two.value / two.total) * 100)}%)`)

    // The denominator must be the reachable population, so a fully-embedded
    // index is `ok` rather than permanently `warn`.
    const everyKindEmbedded = two.value === two.total
    harness.check("a fully embedded index is `ok`, not permanently `warn`", !everyKindEmbedded || two.status === "ok", `value=${two.value} total=${two.total} status=${two.status} pct=${two.percentage}% (pre-fix a fully embedded 30-file index read 30 of 30 = 100% only because the fixture has one kind; on a mixed corpus it read <50% and warned forever)`)

    // A mixed corpus is where the pre-fix ratio actually broke: embeddable
    // kinds covered, other kinds never attempted.
    raw.prepare("INSERT OR REPLACE INTO brain_symbol (id,project_id,file_id,name,symbol_type,line_start,line_end,byte_start,byte_end) VALUES (?,?,?,?,?,?,?,?,?)").run("sym-var-1", pid, one.file_id ?? (raw.prepare("SELECT id FROM brain_file WHERE project_id=? LIMIT 1").get(pid) as any).id, "plantedVar", "variable", 1, 1, 0, 5)
    const mixed = await check()
    harness.check("a symbol kind that is never attempted does not drag the verdict down", mixed.total === two.total && mixed.value === two.value, `targeted population still ${mixed.value}/${mixed.total}; a "variable" symbol was added and the verdict is unchanged (pre-fix the denominator would have grown and the share fallen below the warn line)`)

    // Empty-but-present table is a distinct state from no table.
    raw.prepare("DELETE FROM brain_semantic_embedding WHERE project_id=?").run(pid)
    const emptied = await check()
    harness.check("a present-but-empty embedding table is an error, not a silent 0", emptied.status === "error" && /holds no vectors/.test(emptied.description), `status=${emptied.status} desc=${emptied.description.slice(0, 80)}`)
    harness.negative("and it is distinct from the 'no table at all' branch", !/table does not exist/.test(emptied.description), "the two states had no separate answer before")
  } finally { drop(root, pid) }
}

// ══ 2. The half-built index ═══════════════════════════════════════════════
// EMPTY_INDEX sees an index that reached ZERO files. The detached-refresh record
// sees a failure in THIS process. Neither sees the state a killed rebuild
// actually leaves: some files written, the walk's total unrecorded as reached.
{
  const { root, pid } = await fixture(20)
  try {
    const raw = await BrainDatabase.getRawInstance(pid as any)
    // Simulate a rebuild killed partway: the status row still claims the run
    // finished, and the walk found more files than were written.
    raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=?, status=? WHERE project_id=?").run(50, 20, "complete", pid)
    const r = await getUnifiedHealth(pid, root, {})
    const partial = r.warnings.find((w) => w.code === "INCOMPLETE_INDEX")
    harness.check("a partial index raises INCOMPLETE_INDEX", !!partial, partial?.message?.slice(0, 150) ?? `warnings=${JSON.stringify(r.warnings.map((w) => w.code))}`)
    harness.check("it is an error, not a warning", partial?.severity === "error", String(partial?.severity))
    harness.check("it names the shortfall", /30 file\(s\) were found by the walk but never written/.test(partial?.message ?? ""), partial?.message?.slice(0, 130) ?? "")
    // HLTH-010: this pinned an EXACT sentence that no longer existed anywhere in
    // the tree ("even though the status field says \"complete\"") — grep on
    // src/ returned 0 before and after this lane's change. A gate asserting prose
    // that was never written is green-area rot: it fails forever and tells you
    // nothing about whether the CONTRACT holds. The contract is "when the stored
    // status contradicts the counters, the message says so"; the wording is the
    // message's business. Assert the claim, and assert it only when it applies.
    harness.check("it names the contradiction when the stored status contradicts the counters",
      !r.indexStatus.statusContradicted || /(status field says|contradict)/i.test(partial?.message ?? ""),
      `statusContradicted=${r.indexStatus.statusContradicted} message=${(partial?.message ?? "").slice(-140)}`)
    harness.check("the report exposes it as data, not only prose", r.indexStatus.isIncomplete === true && r.indexStatus.indexShortfall === 30 && r.indexStatus.totalFilesDiscovered === 50, `isIncomplete=${r.indexStatus.isIncomplete} shortfall=${r.indexStatus.indexShortfall} discovered=${r.indexStatus.totalFilesDiscovered}`)
    const line = formatUnifiedHealth(r).split("\n").find((l) => l.startsWith("index:"))!
    harness.check("the index: line cannot be skimmed as a normal one", /INCOMPLETE/.test(line) && /20\/50/.test(line), line.slice(0, 130))
    harness.check("counts are still measured, and still truthful", r.counts.files === 20, `files=${r.counts.files}`)

    // A complete run must NOT trip it — the check cannot be merely "a status
    // row exists".
    raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=? WHERE project_id=?").run(20, 20, pid)
    const whole = await getUnifiedHealth(pid, root, {})
    harness.negative("a finished run does NOT raise INCOMPLETE_INDEX", !whole.warnings.some((w) => w.code === "INCOMPLETE_INDEX"), `warnings=${JSON.stringify(whole.warnings.map((w) => w.code))}`)
    harness.check("and isIncomplete is false", whole.indexStatus.isIncomplete === false && whole.indexStatus.indexShortfall === 0, `isIncomplete=${whole.indexStatus.isIncomplete}`)

    // An incremental run legitimately writes fewer files than the walk found —
    // that is what incremental MEANS. A false positive here would make the
    // warning cry wolf on every incremental refresh, so the boundary matters.
    raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=? WHERE project_id=?").run(20, 3, pid)
    const incr = await getUnifiedHealth(pid, root, {})
    harness.check("an incremental run (indexed < discovered) is reported as incomplete", incr.indexStatus.isIncomplete === true, `indexed=3 discovered=20 -> isIncomplete=${incr.indexStatus.isIncomplete}`)
    // HLTH-010 (same class): pinned the sentence "refresh=true, force=true to
    // rebuild from scratch", which also appears nowhere. What the reader needs is a
    // named REMEDY it can act on — not one specific spelling of it.
    const incrMessage = incr.warnings.find((w) => w.code === "INCOMPLETE_INDEX")?.message ?? ""
    harness.check("and the message names an actionable remedy", /(refresh=true|bb index|force=true)/.test(incrMessage), `an unexplained shortfall must name what to run: ${incrMessage.slice(-140)}`)

    // ── HLTH-003: isIncomplete must be the SAME predicate as derivedStatus ────
    //
    // `isIncomplete` was `indexShortfall !== null` — the RAW gap — while
    // `derivedStatus` was computed from the UNEXPLAINED remainder 250 lines
    // earlier. A run that skipped one oversize file BY RULE therefore reported
    // `derivedStatus: "complete"` and `isIncomplete: true` at once, and the
    // index: line printed "INCOMPLETE" directly beside the SKIPPED_FILES warning
    // whose own text says "this is not a lost write". Two fields of one report,
    // contradicting each other about the same fact.
    //
    // This asserts the INVARIANT (the two agree) rather than either value, so it
    // holds for every shortfall cause: explained skips, unchanged files, mixed,
    // write failure. It is also the assertion that cannot be satisfied by
    // deleting the feature — with no shortfall at all both sides are false.
    const assertAgreement = (label: string, rep: any) =>
      harness.check(`HLTH-003: isIncomplete agrees with derivedStatus — ${label}`,
        rep.indexStatus.isIncomplete === (rep.indexStatus.derivedStatus === "incomplete"),
        `isIncomplete=${rep.indexStatus.isIncomplete} derivedStatus=${JSON.stringify(rep.indexStatus.derivedStatus)} cause=${rep.indexStatus.shortfallCause} unexplained=${rep.indexStatus.unexplainedShortfall} — one report must not say COMPLETE and INCOMPLETE about the same index`)
    assertAgreement("unexplained shortfall", r)
    assertAgreement("complete run", whole)
    assertAgreement("incremental shortfall", incr)

    // The cause that used to be wrong, asserted on its own because it is the one
    // that shipped: a FULLY EXPLAINED skip is not an incomplete index.
    raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=?, status=?, performance_stats=? WHERE project_id=?").run(
      20, 19, "complete", JSON.stringify({ runs: [{ counts: { skippedFiles: 1, unchangedFiles: 0, errorFiles: 0 } }] }), pid)
    const skipped = await getUnifiedHealth(pid, root, {})
    harness.check("HLTH-003: a FULLY EXPLAINED skip is not an incomplete index",
      skipped.indexStatus.shortfallCause === "deliberate-skip" && skipped.indexStatus.isIncomplete === false && skipped.indexStatus.derivedStatus === "complete",
      `cause=${skipped.indexStatus.shortfallCause} isIncomplete=${skipped.indexStatus.isIncomplete} derivedStatus=${JSON.stringify(skipped.indexStatus.derivedStatus)} — the raw gap is 1 file, but the run EXPLAINED it`)
    harness.negative("HLTH-003: and it does not print INCOMPLETE beside 'this is not a lost write'",
      !/INCOMPLETE/.test(formatUnifiedHealth(skipped).split("\n").find((l) => l.startsWith("index:")) ?? ""),
      formatUnifiedHealth(skipped).split("\n").find((l) => l.startsWith("index:"))?.slice(0, 150) ?? "")
    // A PARTIAL stored status is neither "complete" nor an unexplained loss, and
    // must not be silently promoted to complete by this predicate.
    raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=?, status=?, performance_stats=? WHERE project_id=?").run(20, 20, "partial", JSON.stringify({ runs: [] }), pid)
    const part = await getUnifiedHealth(pid, root, {})
    assertAgreement("stored status=partial", part)
    // ...and the raw numbers are still reported, so the fact is not hidden.
    harness.negative("HLTH-003: the raw shortfall is still exposed as data (only the verdict changed)",
      skipped.indexStatus.indexShortfall === 1 && skipped.indexStatus.runSkippedFiles === 1,
      `indexShortfall=${skipped.indexStatus.indexShortfall} runSkippedFiles=${skipped.indexStatus.runSkippedFiles}`)
  } finally { drop(root, pid) }
}

// ══ 2b. IDX-013: the count line and the status line described DIFFERENT STORES ══
//
// The half-built-index block above covers the RECORDED SHORTFALL (walk found N,
// run wrote M<N). IDX-013 is the other shape, and it was invisible: the counts
// are a census of the store, the status line is a statement about a RECORD, and
// when the record claims MORE files than the store holds, the two describe
// different populations with nothing saying so.
//
// Measured before this fix, on a 120-file index with 44 file rows deleted behind
// the tool's back (the same half state the IDX-005 kill probe reaches, made
// deterministic):
//
//     files=76 symbols=988 relationships=3384 …          <- a census of 76
//     index: version=v1.0.0 indexedFiles=120/120 status=complete errors=0
//
// and ZERO warnings of any severity — `healthStatus` stayed `undetermined`, so
// not one of the three states moved. A reader reconciles those two true
// statements into one false belief.
//
// The second arm is the vocabulary the INDEXER ITSELF uses: it writes
// `status:"partial"` while the derived half is outstanding and leaves it there if
// the run dies. That is a KNOWN-incomplete claim from the writer, and it was
// quieter than an unknown one — no warning, no error severity, `undetermined`.
{
  const { root, pid } = await fixture(12)
  try {
    const raw = await BrainDatabase.getRawInstance(pid as any)
    const fileRows = raw.prepare("SELECT id FROM brain_file WHERE project_id=? ORDER BY relative_path").all(pid) as any[]

    // CONTROL: on an agreeing store the counts line must be UNCHANGED, byte for
    // byte. A qualifier that also fires on the clean case is noise, and would
    // have made every healthy report longer for nothing.
    const clean = await getUnifiedHealth(pid, root, {})
    const cleanCounts = formatUnifiedHealth(clean).split("\n").find((l) => l.startsWith("files="))!
    harness.check("IDX-013 control: on an agreeing store the count line carries NO qualifier",
      /^files=\d+ symbols=\d+ relationships=\d+ imports=\d+ syntaxErrors=\d+$/.test(cleanCounts),
      cleanCounts)
    harness.negative("IDX-013 control: and no population/partial finding is raised",
      !clean.warnings.some((w) => w.code === "INDEX_POPULATION_MISMATCH" || w.code === "INDEX_STATUS_PARTIAL"),
      `warnings=${JSON.stringify(clean.warnings.map((w) => w.code))}`)

    // ARM A: rows removed behind the tool's back; the record still says it wrote them all.
    const drop = fileRows.slice(0, Math.ceil(fileRows.length / 3)).map((r: any) => r.id)
    raw.prepare(`DELETE FROM brain_symbol WHERE file_id IN (${drop.map(() => "?").join(",")})`).run(...drop)
    raw.prepare(`DELETE FROM brain_file WHERE id IN (${drop.map(() => "?").join(",")})`).run(...drop)
    const half = await getUnifiedHealth(pid, root, {})
    const halfText = formatUnifiedHealth(half)
    const halfCounts = halfText.split("\n").find((l) => l.startsWith("files="))!
    const halfIndex = halfText.split("\n").find((l) => l.startsWith("index:"))!
    const mismatch = half.warnings.find((w) => w.code === "INDEX_POPULATION_MISMATCH")

    harness.check("IDX-013: a record claiming MORE files than the store holds raises INDEX_POPULATION_MISMATCH",
      !!mismatch, `files=${half.counts.files} recorded=${half.indexStatus.indexedFiles} warnings=${JSON.stringify(half.warnings.map((w) => w.code))}`)
    harness.check("IDX-013: the finding names BOTH populations, not just the disagreement",
      new RegExp(`claims ${half.indexStatus.indexedFiles} file\\(s\\) written`).test(mismatch?.message ?? "") &&
        new RegExp(`HOLDS ${half.counts.files}`).test(mismatch?.message ?? ""),
      mismatch?.message?.slice(0, 180) ?? "no finding")
    harness.check("IDX-013: the COUNT line itself is qualified, so it cannot be read as a census",
      /the index HOLDS/.test(halfCounts) && /the stored record claims/.test(halfCounts),
      halfCounts.slice(0, 220))
    harness.check("IDX-013: the STATUS line says the two populations differ",
      /THE TWO POPULATIONS DIFFER/.test(halfIndex),
      halfIndex.slice(-200))
    harness.negative("IDX-013: it is NOT escalated to an error (recoverable churn must not fail bb health)",
      mismatch?.severity === "warning", String(mismatch?.severity))

    // ARM B: the indexer's own `partial` over a store whose counters agree.
    // Counters restored to the store's real count so ONLY the status differs.
    raw.prepare("UPDATE brain_index_status SET indexed_files=?, total_files=?, status='partial' WHERE project_id=?")
      .run(half.counts.files, half.counts.files, pid)
    const part = await getUnifiedHealth(pid, root, {})
    const partText = formatUnifiedHealth(part)
    const partCounts = partText.split("\n").find((l) => l.startsWith("files="))!
    const partialFinding = part.warnings.find((w) => w.code === "INDEX_STATUS_PARTIAL")
    harness.check("IDX-013: the indexer's own status=partial is a finding, not a silent word",
      !!partialFinding, `warnings=${JSON.stringify(part.warnings.map((w) => w.code))}`)
    harness.check("IDX-013: and the count line names it as a census of what was written so far",
      /a census of the \d+ file\(s\) written so far, NOT the project/.test(partCounts), partCounts.slice(0, 220))
    harness.check("IDX-013: a KNOWN-incomplete store cannot read `undetermined` (quieter than unknown)",
      part.healthStatus === "unhealthy",
      `healthStatus=${part.healthStatus}`)

    // ARM C: the incremental case must NOT be accused. An incremental run
    // legitimately writes fewer files than the store holds; the guard compares
    // only in the direction that no legitimate run can produce.
    raw.prepare("UPDATE brain_index_status SET indexed_files=?, total_files=?, status='complete' WHERE project_id=?")
      .run(Math.max(1, half.counts.files - 3), half.counts.files, pid)
    const incr = await getUnifiedHealth(pid, root, {})
    harness.negative("IDX-013: an incremental record (fewer written than held) is NOT accused",
      !incr.warnings.some((w) => w.code === "INDEX_POPULATION_MISMATCH"),
      `recorded=${incr.indexStatus.indexedFiles} holds=${incr.counts.files} warnings=${JSON.stringify(incr.warnings.map((w) => w.code))}`)
  } finally { drop(root, pid) }
}

// ══ 2c. SYS-014: a measurement against a moving corpus must say WHEN it was taken ══
//
// The reference corpus is a LIVE project: another session commits to it, and its
// index re-refreshes as files change (measured mid-campaign: brain_symbol
// 262,907 -> 262,997 and brain_relationship 980,883 -> 980,903 within one round).
// So a count printed with no clock is not reproducible, and a before/after pair
// spanning a reindex silently becomes a false finding. That is not a theoretical
// risk — it invalidated two lanes' figures.
//
// The declaration half is what this asserts: the moment, the measured index's own
// age, and an UNKNOWN that is genuinely unknown rather than a plausible zero.
{
  const { root, pid } = await fixture(8)
  try {
    const raw = await BrainDatabase.getRawInstance(pid as any)
    const fresh = await getUnifiedHealth(pid, root, {})
    const freshText = formatUnifiedHealth(fresh)
    const measuredLine = freshText.split("\n").find((l) => l.startsWith("measured:")) ?? ""

    harness.check("SYS-014: the report carries a measurement moment as DATA",
      typeof fresh.measurement?.takenAt === "number" && fresh.measurement.takenAt > 0,
      JSON.stringify(fresh.measurement))
    harness.check("SYS-014: takenAt IS the report timestamp (one clock, not two readings)",
      fresh.measurement.takenAt === fresh.timestamp,
      `takenAt=${fresh.measurement.takenAt} timestamp=${fresh.timestamp}`)
    harness.check("SYS-014: the default TEXT states when it was measured",
      /^measured: \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}Z/.test(measuredLine),
      measuredLine.slice(0, 160))
    harness.check("SYS-014: and it names the index age it measured, as data",
      typeof fresh.measurement.indexAgeMs === "number" && fresh.measurement.indexAgeMs >= 0,
      `indexAgeMs=${fresh.measurement.indexAgeMs}`)

    // THE HONEST-ABSENCE ARM: a store with no index write time must report
    // UNKNOWN. Rendering that as 0 would claim the index was written at the
    // instant of the call — a fabricated measurement, which is the defect class
    // this whole lane exists to close.
    raw.prepare("UPDATE brain_index_status SET last_full_index=NULL, last_incremental_index=NULL WHERE project_id=?").run(pid)
    const noTime = await getUnifiedHealth(pid, root, {})
    const noTimeLine = formatUnifiedHealth(noTime).split("\n").find((l) => l.startsWith("measured:")) ?? ""
    harness.check("SYS-014: with no recorded index time the age is null, NOT zero",
      noTime.measurement.indexAgeMs === null && noTime.measurement.indexWrittenAt === null,
      `indexAgeMs=${JSON.stringify(noTime.measurement.indexAgeMs)}`)
    harness.check("SYS-014: and the text says UNKNOWN rather than printing a fake age",
      /UNKNOWN \(not zero\)/.test(noTimeLine), noTimeLine.slice(0, 170))
    harness.negative("SYS-014: it never prints a fabricated 0s age for an unrecorded index",
      !/last written 0s earlier/.test(noTimeLine), noTimeLine.slice(0, 140))

    // And an index that IS old must be flagged, not printed as if current.
    raw.prepare("UPDATE brain_index_status SET last_full_index=? WHERE project_id=?").run(Date.now() - 10 * 60_000, pid)
    const old = await getUnifiedHealth(pid, root, {})
    const oldLine = formatUnifiedHealth(old).split("\n").find((l) => l.startsWith("measured:")) ?? ""
    harness.check("SYS-014: an index older than a minute is flagged STALE-AGE, not silently dated",
      old.measurement.indexAgeMs !== null && old.measurement.indexAgeMs >= 600_000 && /STALE-AGE/.test(oldLine),
      `indexAgeMs=${old.measurement.indexAgeMs} line=${oldLine.slice(0, 150)}`)
  } finally { drop(root, pid) }
}

// ══ 2d. HLTH-012 / gate-5 sweep: THE SURFACES MUST AGREE ON ONE PROVIDER ══
//
// `bb doctor`, `bb setup show` and the CLI all print
// `embeddingChainVerdict(diagnosis)`, which names the not-ready CAUSE with the fix
// that applies (auth -> bb setup, timeout -> retry, 404 -> check the base URL or
// model, no key -> add one). `bb_health --verbose` printed its own two-state
// ternary and collapsed every one of them to "remote NOT usable".
//
// MEASURED before the fix: six distinct not-ready causes, ONE distinct sentence
// from bb_health, FIVE from the helper. So the tool an operator reaches for first
// was the only surface that sent all six faults to the same remediation — the
// SYS-024 shape (the diagnostic confidently names the wrong fix).
//
// This block does not re-implement the verdict; it asserts that bb_health's
// rendered line IS the shared helper's output, which is the property that keeps
// the three surfaces agreeing forever.
{
  const { embeddingChainVerdict } = await import("../../src/brain/semantic/embedding-diagnosis")
  // Scope to the EXECUTABLE line, not the first line that mentions the phrase:
  // the fix's own explanatory comment quotes the old "remote NOT usable" text, so
  // a naive `.find(includes(...))` matched the COMMENT and failed on correct
  // code. The gate asserts a property of the rendered line, so it must read the
  // code line — the same "asserting the wrong population" trap SYS-006's gate hit.
  const source = readFileSync(path.join(process.cwd(), "src/intelligence/health/health-provider.ts"), "utf8")
  const chainLine = source.split("\n").find((l) => l.includes("embedding chain:") && /lines\.push|return |const /.test(l) && !l.trim().startsWith("//")) ?? ""

  harness.check("HLTH-012: the embedding-chain line is rendered by the SHARED helper, not a private ternary",
    /embeddingChainVerdict\(report\.embeddingChain\)/.test(chainLine),
    chainLine.trim().slice(0, 150))
  // `harness.negative(name, pass)` takes the boolean that should be TRUE when the
  // defect is absent, so this must be NEGATED. Writing it unnegated made the
  // check fail on correct code — a gate bug that would have read as a product
  // failure, which is the same class the ledger's HLTH-010 records.
  harness.negative("HLTH-012: and the collapsed two-state ternary is GONE from that line",
    !/remote NOT usable/.test(chainLine), chainLine.trim().slice(0, 150))

  // ── THE BEHAVIOURAL ARM, added because a SOURCE GREP ALONE IS VACUOUS ──────
  //
  // The checks above read the source line. That proves what the code SAYS, not
  // what the tool PRINTS — and thirteen gates in this campaign have been caught
  // green while testing nothing (the last two were green on planted mutants
  // because a small fixture never reached the cap). So this arm feeds a real
  // report with a synthetic diagnosis of each failure cause through the REAL
  // renderer and asserts the RENDERED line names that cause. A source-grep
  // cannot pass this one: if the ternary were restored, or if the line were
  // dropped, the rendered text loses the cause and this fails.
  {
    // A tiny fixture of its own: this arm is about the RENDERER, so it needs a
    // report to render and nothing else. Making it depend on a store state is how
    // a gate becomes vacuous — it would pass by never reaching the assertions.
    const { root: rRoot, pid: rPid } = await fixture(3)
    let built: any
    try { built = await getUnifiedHealth(rPid, rRoot, {}) } finally { drop(rRoot, rPid) }
    // `effectiveConfig` is NULL on a fixture with no provider configured, and the
    // renderer block is gated on `verbose && effectiveConfig`. Spreading the
    // fixture report therefore SKIPPED the block entirely and every behavioural
    // check below read an absent line — the vacuity trap the sweep was told to
    // hunt: the arm looked like it tested the renderer while that section never
    // executed. Supplying a realistic config is what makes the arm reach it.
    const baseReport: any = {
      ...built,
      verbose: true,
      effectiveConfig: { baseURL: "https://example.invalid/v1", model: "test/model", configured: true, sources: { baseURL: "env:BB_EMBEDDING_BASE_URL", model: "env:BB_EMBEDDING_MODEL", apiKey: "env:BB_EMBEDDING_API_KEY" } },
    }
    const diagnoses: Array<[string, any, RegExp]> = [
      ["auth rejected", { disabled: false, remoteReady: false, configured: true, fallbackConfigured: false, chain: [{ keyState: "present" }], problems: [], probe: null, tierOrderDisagreement: null, primaryLayer: null, observedFailures: [{ kind: "auth", status: 401, baseURL: "x", advice: "reenter" }] }, /rejected the key/],
      ["404 model/URL", { disabled: false, remoteReady: false, configured: true, fallbackConfigured: false, chain: [{ keyState: "present" }], problems: [], probe: null, tierOrderDisagreement: null, primaryLayer: null, observedFailures: [{ kind: "not_found", status: 404, baseURL: "x", advice: "check" }] }, /not found/],
      ["timeout", { disabled: false, remoteReady: false, configured: true, fallbackConfigured: false, chain: [{ keyState: "present" }], problems: [], probe: null, tierOrderDisagreement: null, primaryLayer: null, observedFailures: [{ kind: "timeout", status: 0, baseURL: "x", advice: "retry" }] }, /timed out/],
      ["no key", { disabled: false, remoteReady: false, configured: false, fallbackConfigured: false, chain: [{ keyState: "absent" }], problems: [], probe: null, tierOrderDisagreement: null, primaryLayer: null, observedFailures: [] }, /no key/],
    ]
    for (const [label, diagnosis, expected] of diagnoses) {
      const rendered = formatUnifiedHealth({ ...baseReport, embeddingChain: diagnosis })
      const line = rendered.split("\n").find((l: string) => l.startsWith("embedding chain:")) ?? ""
      harness.check(`HLTH-012 behavioural: the RENDERED line names the cause "${label}"`,
        expected.test(line), line.slice(0, 140))
      harness.negative(`HLTH-012 behavioural: and "${label}" is never rendered as a bare "remote NOT usable"`,
        !line.includes("remote NOT usable"), line.slice(0, 140))
    }
  }

  // The helper-level assertion: the causes stay apart, so delegating to it is
  // what buys the reader a correct fix.
  const base: any = { disabled: false, remoteReady: false, configured: true, fallbackConfigured: false, chain: [{ keyState: "present" }], problems: [], probe: null, tierOrderDisagreement: null, primaryLayer: null }
  const verdicts = [
    embeddingChainVerdict({ ...base, observedFailures: [{ kind: "auth", status: 401, baseURL: "x", advice: "reenter" }] }),
    embeddingChainVerdict({ ...base, observedFailures: [{ kind: "timeout", status: 0, baseURL: "x", advice: "retry" }] }),
    embeddingChainVerdict({ ...base, observedFailures: [{ kind: "not_found", status: 404, baseURL: "x", advice: "check" }] }),
    embeddingChainVerdict({ ...base, configured: false, chain: [{ keyState: "absent" }], observedFailures: [] }),
  ]
  harness.check("HLTH-012: the helper names FOUR distinct causes, so delegating to it is the fix",
    new Set(verdicts).size === 4, JSON.stringify(verdicts))
  harness.check("HLTH-012: an auth rejection is never reported as 'not reachable'",
    /rejected the key/.test(verdicts[0]) && !/not reachable/.test(verdicts[0]), verdicts[0])
  harness.check("HLTH-012: a 404 points at the base URL / model, not at the key",
    /not found/.test(verdicts[2]) && /BASE_URL|MODEL/.test(verdicts[2]), verdicts[2])
}

// ══ 3. Refresh concurrency ════════════════════════════════════════════════
// The refresh queue chains per projectId so two refreshes cannot interleave
// their wipes. That was a comment, not a measurement.
{
  const { root, pid } = await fixture(20)
  const h = createToolHandlers().bb_health
  try {
    // Two detached refreshes in the same tick. The second must queue behind the
    // first rather than wiping underneath it.
    const [a, b] = await Promise.all([
      h({ refresh: true, wait: false } as any, { projectId: pid, projectPath: root } as any),
      h({ refresh: true, wait: false } as any, { projectId: pid, projectPath: root } as any),
    ])
    harness.check("two simultaneous detached refreshes both return without throwing", !a.isError && !b.isError, `a=${!!a.isError} b=${!!b.isError}`)
    harness.check("both declare themselves pending, not complete", /started \(pending\)/.test(text(a)) && /started \(pending\)/.test(text(b)), "")
    for (let i = 0; i < 40; i++) {
      await sleep(500)
      const r = await getUnifiedHealth(pid, root, {})
      if (!r.warnings.some((w) => w.code === "REFRESH_IN_PROGRESS" || w.code === "REFRESH_FAILED_ASYNC")) break
    }
    const raw = await BrainDatabase.getRawInstance(pid as any)
    const files = (raw.prepare("SELECT COUNT(*) c FROM brain_file WHERE project_id=?").get(pid) as any).c
    const syms = (raw.prepare("SELECT COUNT(*) c FROM brain_symbol WHERE project_id=?").get(pid) as any).c
    harness.check("the index SURVIVES two concurrent detached refreshes", files === 20 && syms === 20, `files=${files} symbols=${syms} (an interleaved wipe would leave a partial index)`)
    const after = await getUnifiedHealth(pid, root, {})
    harness.negative("and neither is reported as failed", !after.warnings.some((w) => w.code === "REFRESH_FAILED_ASYNC"), `warnings=${JSON.stringify(after.warnings.map((w) => w.code))}`)
    harness.negative("nor as an empty index", !after.warnings.some((w) => w.code === "EMPTY_INDEX"), "")

    // A detached refresh racing a WAITED one: the waited call must not return a
    // snapshot that the detached wipe is concurrently destroying.
    const raced = await Promise.all([
      h({ refresh: true, force: true, wait: false } as any, { projectId: pid, projectPath: root } as any),
      (async () => { await sleep(120); return h({ refresh: true, wait: true } as any, { projectId: pid, projectPath: root } as any) })(),
    ])
    const waitedText = text(raced[1])
    harness.check("a waited refresh racing a detached one still completes", /refresh: completed/.test(waitedText), waitedText.split("\n").find((l) => l.startsWith("refresh:")) ?? "no refresh line")
    const settled = await getUnifiedHealth(pid, root, {})
    const raw2 = await BrainDatabase.getRawInstance(pid as any)
    const files2 = (raw2.prepare("SELECT COUNT(*) c FROM brain_file WHERE project_id=?").get(pid) as any).c
    harness.check("and the index is whole afterwards", files2 === 20, `files=${files2}`)
    harness.negative("with no residual failure record", !settled.warnings.some((w) => w.code === "REFRESH_FAILED_ASYNC" || w.code === "EMPTY_INDEX"), `warnings=${JSON.stringify(settled.warnings.map((w) => w.code))}`)
  } finally { drop(root, pid) }
}

// ══ 4. Selection cost at scale ════════════════════════════════════════════
// Round 1 replaced `LIMIT n` with a full id read plus a hash rank, so selection
// went from O(n) to O(files) in memory. That was noted as a limitation and never
// sized. The schema comments cite 264K-file repositories.
{
  const sizes = [1_000, 25_000, 100_000, 264_000]
  const timings: Array<{ n: number; ms: number; mb: number }> = []
  for (const n of sizes) {
    const rows = new Array<{ id: string; relative_path: string }>(n)
    for (let i = 0; i < n; i++) rows[i] = { id: `f${i.toString(36)}-${(i * 2654435761 % 4294967296).toString(36)}`, relative_path: `src/d${i % 97}/f${String(i).padStart(7, "0")}.ts` }
    const t = Date.now()
    const picked = selectSampleFiles(rows, 200)
    const ms = Date.now() - t
    timings.push({ n, ms, mb: Math.round((n * 56) / 1024 / 1024) })
    if (n === 264_000) {
      harness.check("selection returns the requested count at 264k files", picked.length === 200, `${picked.length} of ${n}`)
      // The round 1 review claimed "a few hundred milliseconds" without
      // measuring. This is the measurement.
      harness.check("selection is not the bottleneck at 264k files", ms < 500, `${ms}ms to rank ${n.toLocaleString()} ids (the first implementation of this same selection took 2,448ms here — it sorted the whole set; the warm-bb_health budget is 2,000ms)`)
    }
  }
  // Superlinear cost would make the O(files) design untenable; the ratio of
  // successive 4x/2.6x/2.6x steps bounds it.
  console.log(`  selection cost: ${timings.map((t) => `${t.n.toLocaleString()}=${t.ms}ms`).join(", ")}`)
  const perFile = timings.map((t) => t.ms / t.n)
  harness.check("cost per file does not grow with corpus size (no superlinear blow-up)", perFile[perFile.length - 1] <= perFile[0] * 4, `ns/file: ${perFile.map((x) => (x * 1e6).toFixed(1)).join(", ")}`)

  // The optimization is only legitimate if it selects the SAME files. This is
  // the whole claim: a bounded insertion over the k smallest hashes must equal
  // a full sort truncated to k, for every size and every k.
  //
  // The contract is about the SET, not the order: the reference is in hash
  // order (that is what it is modelling) and the published function deliberately
  // returns path order so the rendered report is stable. An earlier version of
  // this check compared the two sequences and reported 22 "mismatches" that
  // were all the same k files in a different order.
  {
    const referenceSet = (rows: Array<{ id: string; relative_path: string }>, k: number) =>
      new Set([...rows]
        .sort((a, b) => stableFileHash(a.id) - stableFileHash(b.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .slice(0, Math.min(k, rows.length))
        .map((r) => `${r.id}\u0000${r.relative_path}`))
    let mismatches = 0
    let cases = 0
    for (const n of [0, 1, 2, 199, 200, 201, 5_000, 50_000]) {
      const rows = Array.from({ length: n }, (_, i) => ({ id: `id-${(i * 2654435761 % 4294967296).toString(36)}-${i}`, relative_path: `p/${i}.ts` }))
      for (const k of [1, 7, 200, n, n + 5]) {
        cases++
        const want = referenceSet(rows, k)
        const got = new Set(selectSampleFiles(rows, k).map((r) => `${r.id}\u0000${r.relative_path}`))
        if (want.size !== got.size || ![...want].every((x) => got.has(x))) { mismatches++; if (mismatches < 4) console.log(`    MISMATCH n=${n} k=${k}`) }
      }
    }
    // Deliberate hash collisions AND duplicate ids. brain_file.id is the
    // PRIMARY KEY, so duplicate ids cannot reach this function from the real
    // caller — but a tie-break that is merely accidental is a latent
    // nondeterminism, and the index term makes the selection provably equal to
    // a stable sort truncated to k even here.
    const collided = Array.from({ length: 3_000 }, (_, i) => ({ id: `c${i % 700}`, relative_path: `p/${i}.ts` }))
    for (const k of [50, 500]) {
      cases++
      const want = referenceSet(collided, k)
      const got = new Set(selectSampleFiles(collided, k).map((r) => `${r.id}\u0000${r.relative_path}`))
      if (want.size !== got.size || ![...want].every((x) => got.has(x))) { mismatches++; console.log(`    MISMATCH on colliding ids k=${k}`) }
    }
    harness.check("the fast path selects EXACTLY the same files a stable sort would", mismatches === 0, `${mismatches} mismatch(es) over ${cases} cases: n=0..50,000 x k=1..n+5, plus 3,000 rows sharing only 700 distinct ids (impossible for the real caller, where id is the PRIMARY KEY — included to prove the tie-break is defined rather than accidental)`)

    // And the deliberate ordering contract: the result comes back in path order
    // so two calls render identically.
    const ordered = selectSampleFiles(collided, 40).map((r) => r.relative_path)
    harness.check("the result is returned in relative_path order regardless of hash order", ordered.join(",") === [...ordered].sort().join(","), ordered.slice(0, 3).join(",") + " …")
  }

  // And the O(files) read must not be paid when it buys nothing: asking for
  // every file must not pay a hash rank.
  const all = Array.from({ length: 50_000 }, (_, i) => ({ id: `x${i}`, relative_path: `p/${i}.ts` }))
  const tAll = Date.now()
  selectSampleFiles(all, Number.MAX_SAFE_INTEGER)
  const allMs = Date.now() - tAll
  harness.check("requesting every file is O(n) sort only, not a hash rank", allMs < 1500, `${allMs}ms for 50,000 files returned whole (a path sort, not a hash rank)`)
}

// ══ 5. The two transports, on the same broken index ═══════════════════════
// Round 1 added error-severity warnings (EMPTY_INDEX, INCOMPLETE_INDEX,
// REFRESH_FAILED_ASYNC) without checking what they did to the two callers.
// The CLI maps an error warning to a non-zero exit code; MCP returns a result
// with no isError. That divergence is deliberate — a broken index is the
// ANSWER, not a tool failure — but it was undocumented and untested, which is
// how it becomes a bug.
{
  const { root, pid } = await fixture(20)
  const h = createToolHandlers().bb_health
  try {
    // Healthy index: both transports must agree it is healthy, and neither may
    // signal failure.
    const okMcp = await h({}, { projectId: pid, projectPath: root } as any)
    harness.check("MCP: a healthy index is not an error result", !okMcp.isError, `isError=${okMcp.isError}`)
    // HLTH-001: a DEFAULT call runs no integrity battery, so the store is
    // UNVALIDATED and the honest answer is `undetermined`/null. The old assertion
    // here demanded `healthy === true` — i.e. it asserted the defect. It could not
    // go red for the thing that mattered because `true` was what the bug produced.
    harness.check("MCP: a default call reports UNDETERMINED, not a claimed pass",
      (okMcp as any).healthy === null && (okMcp as any).healthStatus === "undetermined",
      `healthy=${JSON.stringify((okMcp as any).healthy)} healthStatus=${JSON.stringify((okMcp as any).healthStatus)} — no battery ran, so no verdict exists`)
    // The other arm: run the battery and the same store yields a real answer.
    // Both halves are asserted together so a permanently-null channel fails.
    const okValidatedMcp = await h({ integrity: true } as any, { projectId: pid, projectPath: root } as any)
    harness.check("MCP: integrity:true turns that into a REAL verdict on the same store",
      typeof (okValidatedMcp as any).healthy === "boolean" && (okValidatedMcp as any).healthStatus !== "undetermined",
      `healthy=${JSON.stringify((okValidatedMcp as any).healthy)} healthStatus=${JSON.stringify((okValidatedMcp as any).healthStatus)}`)
    harness.check("MCP: and a genuinely clean index is then reported healthy=true",
      (okValidatedMcp as any).healthy === true && (okValidatedMcp as any).healthStatus === "healthy",
      `healthy=${JSON.stringify((okValidatedMcp as any).healthy)} healthStatus=${JSON.stringify((okValidatedMcp as any).healthStatus)}`)
    harness.check("MCP: no error-severity line is printed", !/^error: \[/m.test(text(okMcp)), text(okMcp).split("\n").filter((l) => l.startsWith("error:")).join("|") || "none")

    // Now break it in the way a killed rebuild does, and check BOTH surfaces.
    const raw = await BrainDatabase.getRawInstance(pid as any)
    raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=?, status=? WHERE project_id=?").run(50, 20, "complete", pid)
    const brokenMcp = await h({}, { projectId: pid, projectPath: root } as any)
    harness.check("MCP: a broken index is STILL not a tool failure (isError stays unset)", !brokenMcp.isError, `isError=${brokenMcp.isError} — the tool did its job; the index is the finding`)
    // An error-severity finding is MEASURED on the cheap path (it is read from
    // stored rows, not inferred), so this needs no battery: the answer is a real
    // `false`/`unhealthy`, not `undetermined`.
    harness.check("MCP: but `healthy` is false", (brokenMcp as any).healthy === false, `healthy=${(brokenMcp as any).healthy}`)
    harness.check("MCP: and the third state is reserved for 'not looked', not for 'broken'",
      (brokenMcp as any).healthStatus === "unhealthy",
      `healthStatus=${JSON.stringify((brokenMcp as any).healthStatus)} — a measured error is a verdict, so it must not read as undetermined`)
    harness.check("MCP: and the error is legible in the text", /^error: \[INCOMPLETE_INDEX\]/m.test(text(brokenMcp)), text(brokenMcp).split("\n").find((l) => l.startsWith("error:"))?.slice(0, 90) ?? "absent")

    // The CLI's contract: an error-severity warning is a non-zero exit. That is
    // asserted in src/cli/index.ts, not here, but the *input* to that decision
    // is this report — so the gate asserts the report carries what the CLI
    // reads, and that the two surfaces cannot disagree about severity.
    const report = await getUnifiedHealth(pid, root, {})
    // HLTH-009: this MODELLED the CLI's decision as `warnings.some(severity ===
    // "error")`, which is what cmdHealth used to do. It was a faithful model of a
    // decision that was itself wrong: `--integrity` prints `health: UNHEALTHY`
    // from the battery's CHECKS while producing zero error-severity WARNINGS, so
    // the real command exited 0. A gate that mirrors the implementation will
    // always agree with it; this one now mirrors the CONTRACT (`healthStatus`),
    // which is what cmdHealth reads.
    const cliWouldExit1 = report.healthStatus === "unhealthy"
    const mcpHealthy = (brokenMcp as any).healthy
    // HLTH-001 STRENGTHENED THIS, it did not weaken it. Under pre-fix code the two
    // predicates were literally the same expression only by coincidence: the MCP
    // side read a verdict that usually did not exist and defaulted to `true`,
    // while the CLI side read severity. They agreed here only because the fixture
    // reprised a change that added an error warning. Now BOTH are projections of
    // one derived `healthStatus`, so agreement is structural. The mapping is still
    // asserted because the CLI's `false`-branch is a real consumer contract, and
    // the `undetermined` arm below pins the case where they must diverge.
    harness.check("the CLI's exit-code decision and MCP's `healthy` are the SAME predicate", cliWouldExit1 === (mcpHealthy === false), `cli.exit(1)=${cliWouldExit1} mcp.healthy=${JSON.stringify(mcpHealthy)} — both are now projections of ONE derived healthStatus, not two expressions that happened to line up`)
    harness.check("so the two transports cannot disagree about a broken index", (cliWouldExit1 && mcpHealthy === false) || (!cliWouldExit1 && mcpHealthy === true), "")

    // ── HLTH-009: the case where the two predicates DIVERGE ─────────────────
    //
    // Everything above uses a fixture that raises an error-severity WARNING, so
    // `warnings.some(severity === "error")` and `healthStatus === "unhealthy"`
    // agree and the old decision looked right. They do NOT agree on the state
    // `--integrity` actually produces: the battery's findings are CHECKS, so a
    // store can be `unhealthy` with zero error-severity warnings.
    //
    // Measured on the live 7,773-file store: verdict=broken, 5 error-severity
    // checks, 0 error-severity warnings — `bb health --integrity` printed
    // `health: UNHEALTHY` and exited 0.
    //
    // This block builds that shape and asserts the CLI's decision reads the
    // ANSWER, not a narrower list. It is the assertion that goes red on the
    // pre-fix predicate and stays green on the current one, which is why it is
    // here rather than folded into the checks above.
    {
      // A warning-only store: stale files, no error-severity finding.
      raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=?, status=? WHERE project_id=?").run(20, 20, "complete", pid)
      const warnOnly = await getUnifiedHealth(pid, root, {})
      const warnCli1 = warnOnly.warnings.some((w) => w.severity === "error")
      harness.check("HLTH-009: a warning-only store does NOT exit 1, under either predicate",
        warnOnly.healthStatus !== "unhealthy" && warnCli1 === false,
        `healthStatus=${JSON.stringify(warnOnly.healthStatus)} errors=${JSON.stringify(warnOnly.warnings.filter((w: any) => w.severity === "error").map((w: any) => w.code))} — this is what keeps the exit code meaningful`)

      // The real decision, read from the source: cmdHealth must branch on
      // healthStatus. Asserting the CONTRACT here (rather than modelling it)
      // is what keeps this gate from drifting with the implementation.
      const cliSrc = readFileSync(path.resolve("src/cli/index.ts"), "utf8")
      const cmdHealthBody = cliSrc.slice(cliSrc.indexOf("async function cmdHealth"), cliSrc.indexOf("async function cmdTool"))
      harness.check("HLTH-009: cmdHealth's exit decision reads healthStatus",
        /report\.healthStatus === "unhealthy"/.test(cmdHealthBody),
        "the exit code must follow the answer the command printed")
      harness.negative("HLTH-009: and no longer reads ONLY the error-warning list",
        !/if \(report\.warnings\.some\(\(w\) => w\.severity === "error"\)\) process\.exitCode = 1/.test(cmdHealthBody),
        "that list excludes the battery's checks, which is how UNHEALTHY printed beside exit 0")
      // The MCP side and the CLI side must be the same predicate — the property
      // the check above states, here asserted against the SOURCE that decides it.
      harness.check("HLTH-009: the CLI and MCP read the SAME predicate",
        /report\.healthStatus === "unhealthy"/.test(cmdHealthBody) && /healthyBooleanFor|report\.healthStatus/.test(readFileSync(path.resolve("src/mcp/tools/bb_health/handler.ts"), "utf8")),
        "two projections of one derived status, not two expressions that happen to line up")
    }
    // ...AND the case the boolean used to get wrong: a store NOBODY VALIDATED must
    // not read as certified. This fixture's battery reports error-severity checks,
    // so on THIS store `integrity:true` resolves to `unhealthy` rather than
    // `healthy` — the state being pinned here is the MAPPING, not a fixture state:
    //
    //   severity error present            -> "unhealthy"    (measured, no battery needed)
    //   no severity error, no verdict     -> "undetermined" (the HLTH-001 default)
    //   no severity error, verdict ok     -> "healthy"
    //
    // The middle row is the one that used to answer `true`. It is asserted on the
    // DEDICATED fixture at the top of this block (a clean index, default call), so
    // this check can be about the mapping itself: `undetermined` never projects to
    // `true`, and an error finding never projects to `undetermined`.
    harness.check("an UNDETERMINED store is never certified, and a measured error is never called undetermined",
      !(report.healthStatus === "unhealthy" && mcpHealthy === null) && !(report.healthStatus === "undetermined" && mcpHealthy === true),
      `report.healthStatus=${JSON.stringify(report.healthStatus)} mcp.healthy=${JSON.stringify(mcpHealthy)} — the tri-state must map (unhealthy -> false, undetermined -> null, healthy -> true) and never cross`)

    // And a warning (not an error) must NOT flip either one — otherwise every
    // stale file would make `bb health` exit 1. The index has to be put back
    // into a complete state first, or the INCOMPLETE_INDEX error planted above
    // is still in the report and the check cannot distinguish the two.
    raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=?, status=? WHERE project_id=?").run(20, 20, "complete", pid)
    raw.prepare("UPDATE brain_file SET has_syntax_errors=1 WHERE project_id=?").run(pid)
    const warnOnly = await h({}, { projectId: pid, projectPath: root } as any)
    // A warning-severity finding is a fact about a FILE, not a fault in the index,
    // so it must not BY ITSELF flip the answer into `unhealthy`. It does not
    // manufacture a verdict either: with no battery there is still no verdict, so
    // the default is `undetermined`/null — and if the cheap path DID see an error
    // it is a real `false`. Both are honest; what is forbidden is `true` from a
    // store nothing validated. (HLTH-001: the old assertion demanded `=== true`.)
    harness.check("a WARNING-severity finding never produces healthy=true without a verdict",
      (warnOnly as any).healthy !== true || (warnOnly as any).healthStatus === "healthy",
      `healthy=${JSON.stringify((warnOnly as any).healthy)} healthStatus=${JSON.stringify((warnOnly as any).healthStatus)} with SYNTAX_ERRORS present — a warning is a fact about a FILE, and true is only reachable through a real verdict`)
    // A warning must not flip a VALIDATED index to `unhealthy` EITHER. This
    // fixture's battery carries error-severity checks of its own, so the invariant
    // that can be asserted here is the one that matters and is fixture-independent:
    // whatever the validated answer is, `unhealthy` must not be caused by the
    // warning alone — compare the validated answer to the same index with the
    // syntax-error flag cleared.
    // The scale matters, and the first draft of this check learned it the hard way:
    // flagging ALL 20 files made the BATTERY escalate (a corpus that is entirely
    // unparseable is a fault in the INDEX, not a fact about a file), so comparing
    // that to a clean corpus measured the battery's threshold, not the warning.
    // The claim being pinned is about ONE unparseable file among many: a warning.
    raw.prepare("UPDATE brain_file SET has_syntax_errors=0 WHERE project_id=?").run(pid)
    const cleanValidated = await h({ integrity: true } as any, { projectId: pid, projectPath: root } as any)
    raw.prepare("UPDATE brain_file SET has_syntax_errors=1 WHERE project_id=? AND id=(SELECT id FROM brain_file WHERE project_id=? ORDER BY relative_path LIMIT 1)").run(pid, pid)
    const oneBadFile = await h({ integrity: true } as any, { projectId: pid, projectPath: root } as any)
    harness.check("ONE unparseable file among many does not change a VALIDATED verdict",
      oneBadFile.healthStatus === cleanValidated.healthStatus,
      `with 1 syntax-error file=${JSON.stringify(oneBadFile.healthStatus)} clean=${JSON.stringify(cleanValidated.healthStatus)} — a warning is a fact about a FILE; deriveHealthy counts degraded as healthy`)
    harness.check("and it is still not an error result", !warnOnly.isError, "")
    harness.check("and the warning is still visible in the text", /^warning: \[SYNTAX_ERRORS\]/m.test(text(warnOnly)), text(warnOnly).split("\n").find((l) => l.startsWith("warning:"))?.slice(0, 80) ?? "absent")

    // `history: true` answers in raw JSON and is the mode a consumer is
    // MOST likely to branch on — so it is the one that must not be the one
    // missing the machine-readable field. Round 2 added `healthy` and left it
    // off this branch.
    //
    // The index is COMPLETE and warning-free right now (the check above left it
    // that way), so it has to be re-broken before "is it healthy" means
    // anything here. A first version of this block asserted healthy===false
    // against a healthy fixture and passed for the wrong reason on the way to
    // failing for the right one.
    raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=?, status=? WHERE project_id=?").run(50, 20, "complete", pid)
    const brokenHistory = await h({ history: true } as any, { projectId: pid, projectPath: root } as any)
    harness.check("the history mode also carries `healthy`", (brokenHistory as any).healthy === false, `healthy=${(brokenHistory as any).healthy} on an INCOMPLETE index — round 2 returned a bare textResult here, so the one mode that answers in JSON had no channel`)
    harness.check("and it is still not an error result", !brokenHistory.isError, `isError=${brokenHistory.isError}`)
    harness.check("the history payload is the documented JSON shape", /^\{\s*"health"/.test(text(brokenHistory)), text(brokenHistory).slice(0, 40).replace(/\n/g, "\\n"))
    // The field must be derived, not hardcoded: a healthy index in history mode
    // has to say so.
    raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=?, status=? WHERE project_id=?").run(20, 20, "complete", pid)
    const okHistory = await h({ history: true } as any, { projectId: pid, projectPath: root } as any)
    // The INCOMPLETE_INDEX error above was reverted to 20/20 just before this call,
    // so this store's cheap path is clean: the honest default answer is
    // `undetermined`, NOT a claimed `false` and NOT a claimed `true`.
    harness.check("a clean-cheap-path store in history mode declines to certify without a battery", (okHistory as any).healthy !== true, `healthy=${JSON.stringify((okHistory as any).healthy)} healthStatus=${JSON.stringify((okHistory as any).healthStatus)}`)
    // The counterpart in history mode: a DEFAULT call has no verdict, so the JSON
    // payload must carry `null`/`undetermined` and not a claimed pass. This is the
    // HLTH-001 default arm inside the JSON branch, which is the one a consumer is
    // most likely to parse.
    const okHistoryDefault = await h({ history: true } as any, { projectId: pid, projectPath: root } as any)
    const okHistoryDefaultPayload = JSON.parse(text(okHistoryDefault))
    harness.check("and a DEFAULT call in history mode carries undetermined, not a claimed pass",
      okHistoryDefaultPayload.healthy === null && okHistoryDefaultPayload.healthStatus === "undetermined" && okHistoryDefaultPayload.health?.healthStatus === "undetermined",
      `payload healthy=${JSON.stringify(okHistoryDefaultPayload.healthy)} healthStatus=${JSON.stringify(okHistoryDefaultPayload.healthStatus)} report=${JSON.stringify(okHistoryDefaultPayload.health?.healthStatus)} — the JSON branch had no verdict and used to have no way to say so`)
    harness.check("and the boolean is absent-as-null rather than dropped from the JSON",
      "healthy" in okHistoryDefaultPayload && "healthStatus" in okHistoryDefaultPayload,
      `keys=${Object.keys(okHistoryDefaultPayload).join(",")} — a dropped field reads as 'not applicable'; null reads as 'not determined'`)
    // The same predicate on both branches, proved by one state change flipping
    // both. This is the property round 2 got half of.
    raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=? WHERE project_id=?").run(50, 20, pid)
    const textAfterRes = await h({}, { projectId: pid, projectPath: root } as any) as any
    const histAfterRes = await h({ history: true } as any, { projectId: pid, projectPath: root } as any) as any
    const textAfter = textAfterRes.healthy
    const histAfter = histAfterRes.healthy
    harness.check("both output shapes flip on the SAME state change", textAfter === histAfter && textAfter === false, `text=${JSON.stringify(textAfter)} history=${JSON.stringify(histAfter)} on one broken index`)
    // ...and they carry the SAME WORD, not merely the same boolean. Two channels
    // that agree on `false` but disagree on `unhealthy` vs `undetermined` would
    // still be describing the store two different ways.
    harness.check("both output shapes carry the SAME healthStatus, not just the same boolean",
      textAfterRes.healthStatus === histAfterRes.healthStatus && textAfterRes.healthStatus === "unhealthy",
      `text=${JSON.stringify(textAfterRes.healthStatus)} history=${JSON.stringify(histAfterRes.healthStatus)}`)

    // And the shape difference is documented where a caller will read it.
    const historyDesc = (PUBLIC_TOOL_DESCRIPTORS.find((d) => d.name === "bb_health")!.inputSchema.properties as any).history.description as string
    harness.check("the shape change is declared in the schema description", /CHANGES THE OUTPUT SHAPE/.test(historyDesc) && /\{ health, history, healthy, healthStatus \}/.test(historyDesc), historyDesc.slice(0, 120))
    // HLTH-001: the descriptor must declare the TRI-STATE, not the old boolean —
    // a contract that cannot be read from the schema is a contract callers guess.
    harness.check("and the three-state contract is declared there too",
      /same top-level three-state pair/.test(historyDesc) && /healthy: boolean \| null/.test(historyDesc),
      historyDesc.slice(0, 160))
  } finally { drop(root, pid) }
}

try { embeddingServer.close() } catch {}
harness.emit()
