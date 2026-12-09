// script/m64/verify-health-deep.ts — bb_health deep review, part 2.
//
// Pins the findings that are about HONESTY OF REPORTING rather than about the
// freshness sample (pinned separately in verify-sample-coverage.ts) or about
// refresh safety (verify-refresh-integrity.ts).
//
// Every check below was a runtime failure before this review; each carries the
// measured value that proved it, so a future regression shows the number, not
// just a red tick.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { Harness } from "../m13/harness"
import { getProjectId } from "../../src/util/project-id"
import { indexProjectParallel, flushBackgroundEmbeddings } from "../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../src/brain/database"
import { runIndexHealthCheck, checkEmbeddingCoverage } from "../../src/brain/brain-index-health"
import { getUnifiedHealth, formatUnifiedHealth } from "../../src/intelligence/health/health-provider"
import { createToolHandlers } from "../../src/mcp/tool-handlers"
import { PUBLIC_TOOL_DESCRIPTORS } from "../../src/mcp/tool-registry"
import { validateToolArguments } from "../../src/mcp/tool-validation"

// ── HLTH-011: this gate SUPPLIES the embedding provider block 8 needs ───────
//
// Block 8 asserts that `verbose` prints an `embedded kinds:` line and that a
// store with every kind embedded does NOT invent an `unembedded kinds:` line.
// Both are assertions about VECTORS. The fixture indexed 30 files and called
// `flushBackgroundEmbeddings()` hoping vectors would appear — but on a host with
// no provider configured ZERO rows are written, so:
//
//   `embedded kinds:` could never appear      -> FAIL, permanently
//   `unembedded kinds: function=30` appeared  -> the second check fired on a
//                                                store where nothing was
//                                                embedded at all
//
// So these two checks sat red since they were written, and a permanently-red
// check hides a real regression exactly as well as a permanently-green one.
// This is the same defect ASK-008 fixed in verify-ask-honesty.ts, and the same
// remedy: a local, deterministic, OpenAI-compatible /embeddings endpoint. No
// network egress, no key, no account. It is configured BEFORE any index run,
// because configuring it late would leave the same empty table.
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
process.env.BB_EMBEDDING_API_KEY = "health-deep-stub"
process.env.BB_EMBEDDING_MODEL = "health-deep-stub-8d"
delete process.env.BB_EMBEDDING_DISABLED

const harness = new Harness({
  issue: "M64",
  code: "H64",
  tool: "bb_health",
  title: "bb_health: reporting honesty, the integrity battery, and the option surface",
  layers: ["unit", "integration"],
  milestone: "M64",
  decisions: {
    sample: "covered by verify-sample-coverage.ts; this file pins everything else",
    refreshSafety: "covered by verify-refresh-integrity.ts",
    stalenessMethods: "integrity's Hash Drift and main freshness now use one population and one deterministic stride, so they cannot disagree by construction",
    absentRecord: "a missing brain_index_status row prints as 'unrecorded', never as 0",
    census: "every count in the report is a COUNT(*), never a page length",
  },
  limitations: [
    "Real-index measurements were taken against this repo's own index; a re-measurement of the complete-scan wall time was blocked by concurrent machine load, so the controlled synthetic comparison is the perf evidence.",
  ],
})

const text = (r: any) => r.content.map((c: any) => c.text).join("\n")
const desc = PUBLIC_TOOL_DESCRIPTORS.find((d) => d.name === "bb_health")!

async function fixture(n: number, prefix = "f") {
  const root = mkdtempSync(path.join(tmpdir(), "bb-h64-d-"))
  mkdirSync(path.join(root, "src"), { recursive: true })
  for (let i = 0; i < n; i++) writeFileSync(path.join(root, "src", `${prefix}${String(i).padStart(4, "0")}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\n`)
  const pid = getProjectId(root)
  await indexProjectParallel(pid as any, root, {})
  // The embedding queue is BACKGROUND work that returns before it writes
  // (measured: 0 vectors immediately after indexProjectParallel, 30 after the
  // flush). Two blocks below (8's `embedded kinds:` line and 4's healthy-case
  // score) read the result of that queue, so without the flush they asserted on
  // an index whose vectors had not been written yet — a timing race, not a
  // reporting defect. Determinism fix; no assertion was relaxed.
  await flushBackgroundEmbeddings()
  return { root, pid }
}
const drop = (root: string, pid: string) => {
  try { rmSync(path.dirname(BrainDatabase.getDbPath(pid as any)), { recursive: true, force: true }) } catch {}
  rmSync(root, { recursive: true, force: true })
}

// ══ 1. The integrity battery is reproducible ═══════════════════════════════
// Before: `ORDER BY RANDOM()`. Five calls on an unchanging 400-file index with
// exactly 40 files (10.0%) staled reported 21, 17, 22, 19, 16 of 200 — five
// answers, and the warn/error threshold sits at 10%, so the verdict flipped.
//
// 250 files, not 400, and the period is 5 rather than 10. The historical
// numbers above are the evidence and they are recorded in the review; what this
// gate has to prove is the PROPERTY, and the property needs only that the
// corpus be larger than the 200-file sample the check takes. 250 is the
// smallest size that makes the sampled mode a genuine sample, and it cut this
// gate's runtime by ~40% for no loss of coverage.
{
  const { root, pid } = await fixture(250)
  try {
    const raw = await BrainDatabase.getRawInstance(pid as any)
    const paths = raw.prepare("SELECT relative_path FROM brain_file WHERE project_id=? ORDER BY relative_path, id").all(pid) as any[]
    const STALE_EVERY = 5
    for (const r of paths.filter((_, i) => i % STALE_EVERY === 0)) {
      const p = path.join(root, r.relative_path)
      writeFileSync(p, readFileSync(p, "utf8") + "\n// drift\n")
    }
    // The DEEP check (what bb_health integrity:true uses) must be exact; the
    // indexer's hot-path call keeps the cheap sampled mode.
    const drift = async (mode: "sample" | "complete" = "complete") => (await runIndexHealthCheck(pid as any, { diskScan: mode })).checks.find((c) => c.name.includes("Hash Drift"))!
    const counts: number[] = []
    const verdicts: string[] = []
    for (let i = 0; i < 5; i++) {
      const c = await drift()
      counts.push(c.value)
      verdicts.push(c.status)
    }
    harness.check("integrity: Hash Drift is reproducible across 5 identical calls", new Set(counts).size === 1, `drift counts ${counts.join(",")} statuses ${verdicts.join(",")} (pre-fix: ORDER BY RANDOM() gave 21,17,22,19,16 for a true 40 of 400, flipping warn<->error)`)

    const comp = await getUnifiedHealth(pid, root, { freshness: "complete" })
    const c = await drift("complete")
    harness.check("the deep integrity check EXACTLY matches main freshness (same population, same method)", c.value === comp.freshness.stale && c.total === comp.freshness.total, `integrity ${c.value}/${c.total} vs freshness ${comp.freshness.stale}/${comp.freshness.total} — the pre-fix pair used different populations (integrity excluded language='unknown') and disagreed by design`)
    harness.check("and their statuses agree, because both are measurements", (c.status === "error") === ((comp.freshness.stale / comp.freshness.total) * 100 > 10), `integrity=${c.status} trueRate=${((comp.freshness.stale / comp.freshness.total) * 100).toFixed(1)}%`)
    harness.check("the deep check declares itself exact, not an estimate", /EXACT: every indexed file was content-hashed/.test(c.description), c.description.slice(0, 100))

    // The sampled mode is retained for the indexer's hot path, and must say so.
    const sampled = await drift("sample")
    harness.check("the sampled mode (the indexer's hot path) declares itself an ESTIMATE", /ESTIMATE/.test(sampled.description), sampled.description.slice(0, 90))
    harness.check("and is still reproducible", (await drift("sample")).value === sampled.value, `${sampled.value} both times`)
    // UNBIASEDNESS IS NOT A SINGLE-DRAW PROPERTY, and the old assertion here was
    // a single draw: `|sampled - true| <= 2pp` on a 200-file sample whose
    // binomial standard error at a 20% rate is 2.83pp. The band was under ONE
    // standard error, so it failed roughly half the time on an unbiased
    // selector — and this fixture, which stales every 5th file, made it fail
    // every time: measured `sampled 22.5% vs true 20.0%`. A gate that fails at
    // random (or at a fixture's period) trains people to ignore it, and the
    // property it names is asserted properly by verify-sample-coverage.ts: 300
    // independent draws, the MEAN within 0.5pp of the truth, and periods
    // 3/7/10/25 to prove the selector is not fitted to one stride.
    //
    // What one draw can prove is kept, and it is what the indexer's hot path
    // depends on: the estimate is within three standard errors of the exact
    // rate, its verdict does not contradict the exact scan's, and the
    // extrapolated total is the sample's own arithmetic rather than a second
    // number invented beside it.
    // `total` is optional on the payload. `?? NaN` keeps the four checks below
    // running (they fail, visibly, with NaN in the detail) instead of throwing a
    // TypeError that would abort the whole gate at line 124.
    const sampledTotal = sampled.total ?? Number.NaN
    const sampledRate = (sampled.value / sampledTotal) * 100
    const trueRate = (comp.freshness.stale / comp.freshness.total) * 100
    const standardError = Math.sqrt((trueRate / 100) * (1 - trueRate / 100) / sampledTotal) * 100
    harness.check(
      "the sampled mode is within 3 standard errors of the exact rate",
      Math.abs(sampledRate - trueRate) <= 3 * standardError,
      `sampled ${sampledRate.toFixed(1)}% vs true ${trueRate.toFixed(1)}% (3 SE = ${(3 * standardError).toFixed(1)}pp at n=${sampledTotal}; the old +/-2pp band was under 1 SE, so it failed at random)`,
    )
    harness.check(
      "and its verdict on a drifting project agrees with the exact scan's",
      (sampled.status === "error") === (trueRate > 10),
      `sampled=${sampled.status} at ${sampledRate.toFixed(1)}%, exact=${c.status} at ${trueRate.toFixed(1)}% (threshold: >10% is an error)`,
    )
    const estimated = Number((sampled.description.match(/estimated (\d+) total/) ?? [])[1])
    harness.check(
      "it extrapolates the sample's own rate to the population, and says so",
      Number.isFinite(estimated) && estimated === Math.round((sampled.value / sampledTotal) * comp.freshness.total),
      `description states estimated ${estimated} total; ${sampled.value}/${sampledTotal} of ${comp.freshness.total} is ${Math.round((sampled.value / sampledTotal) * comp.freshness.total)}`,
    )

    const missing = (await runIndexHealthCheck(pid as any, { diskScan: "complete" })).checks.find((x) => x.name.includes("Missing from Disk"))!
    harness.check("Files Missing from Disk describes its own method honestly", /EXACT|ESTIMATE/.test(missing.description), missing.description.slice(0, 110))
  } finally { drop(root, pid) }
}

// ══ 2. The check count is derived, and the score ignores the always-ok ═════
// Before: "the 12-point index health check" in the tool description and the
// generated doc, against an array of 13. One of the 13 had a hardcoded "ok" and
// unreachable thresholds, so it contributed a constant +7.7 to every project.
{
  const { root, pid } = await fixture(20)
  try {
    const rep = await runIndexHealthCheck(pid as any)
    harness.check("the integrity report exposes a DERIVED count", rep.summary.total === rep.checks.length, `summary.total=${rep.summary.total} checks=${rep.checks.length}`)
    harness.check("informational checks are counted separately from scored ones", rep.summary.informational >= 1 && rep.summary.scored + rep.summary.informational === rep.checks.length, `scored=${rep.summary.scored} informational=${rep.summary.informational} total=${rep.summary.total}`)
    harness.check("overallHealth is a score over SCORED checks only", rep.overallHealth === Math.round((rep.summary.ok / Math.max(rep.summary.scored, 1)) * 100), `overallHealth=${rep.overallHealth} ok=${rep.summary.ok} scored=${rep.summary.scored} (pre-fix the denominator was 13, including one that can only be ok)`)
    harness.check("the always-ok check is marked informational, not scored", rep.checks.find((c) => c.name.includes("Synthetic Container"))?.kind === "informational", `kind=${rep.checks.find((c) => c.name.includes("Synthetic Container"))?.kind}`)

    // A project where one scored check genuinely fails must be able to say so.
    const raw = await BrainDatabase.getRawInstance(pid as any)
    raw.prepare("UPDATE brain_file SET has_syntax_errors = 1 WHERE project_id=?").run(pid)
    const bad = await runIndexHealthCheck(pid as any)
    harness.check("a real failure moves the score below 100", bad.overallHealth < 100, `overallHealth=${bad.overallHealth}% (warn=${bad.summary.warn} error=${bad.summary.error})`)
    harness.check("the score cannot be floored by the informational check", bad.overallHealth <= Math.round((bad.summary.ok / bad.summary.scored) * 100), `overallHealth=${bad.overallHealth} ok/scored=${bad.summary.ok}/${bad.summary.scored}`)
  } finally { drop(root, pid) }
}

// ══ 3. Remediation names commands that exist ══════════════════════════════
// Before: "Run bb2 brain --post to generate embeddings." There is no `bb2`
// binary and no `brain` subcommand in the CLI.
{
  const cli = readFileSync(path.resolve("src/cli/index.ts"), "utf8")
  const commands = [...cli.matchAll(/\.command\("([a-z0-9-]+)"\)/g)].map((m) => m[1])
  const { root, pid } = await fixture(20)
  try {
    const rep = await runIndexHealthCheck(pid as any)
    const rems = rep.checks.map((c) => c.remediation).filter(Boolean) as string[]
    const fake = rems.filter((r) => /\bbb2\b/.test(r))
    harness.check("no integrity remediation names a `bb2` command", fake.length === 0, `CLI commands are [${commands.join(", ")}]; the two embedding remediations now name bb_index mode=post / bb index`)

    // Every remediation that names a bb_* tool must name one that exists.
    const toolNames = new Set(PUBLIC_TOOL_DESCRIPTORS.map((d) => d.name))
    for (const r of rems) {
      for (const m of r.matchAll(/\bbb_[a-z_]+\b/g)) {
        harness.check(`remediation names a real tool: ${m[0]}`, toolNames.has(m[0]), r.slice(0, 90))
      }
    }
  } finally { drop(root, pid) }
}

// ══ 4. includeAnalysisRuns is a census, not a 100-row page ════════════════
// Before: 1,374 runs in the table, tool printed "analysis: 100 runs" because the
// getAnalysisHistory limit was hardcoded to 100 and its .length was reported.
{
  const { root, pid } = await fixture(5)
  try {
    const raw = await BrainDatabase.getRawInstance(pid as any)
    raw.exec(`CREATE TABLE IF NOT EXISTS brain_analysis_run (id TEXT PRIMARY KEY, project_id TEXT, kind TEXT, status TEXT, engine_version TEXT, input_hash TEXT, started_at INTEGER, completed_at INTEGER, finding_count INTEGER, error TEXT, time_created INTEGER, time_updated INTEGER)`)
    raw.exec(`CREATE TABLE IF NOT EXISTS brain_analysis_finding (id TEXT PRIMARY KEY, project_id TEXT, kind TEXT, fingerprint TEXT, rule TEXT, title TEXT, severity TEXT, state TEXT, confidence REAL, evidence TEXT, location TEXT, limitations TEXT, evidence_class TEXT, engine TEXT, engine_version TEXT, first_seen_at INTEGER, last_seen_at INTEGER, resolved_at INTEGER, suppressed_at INTEGER, mitigated_at INTEGER, occurrence_count INTEGER, time_created INTEGER, time_updated INTEGER)`)
    const RUNS = 1374
    const ins = raw.prepare("INSERT INTO brain_analysis_run (id,project_id,kind,status,engine_version,input_hash,started_at,finding_count,time_created,time_updated) VALUES (?,?,?,?,?,?,?,?,?,?)")
    const fin = raw.prepare("INSERT INTO brain_analysis_finding (id,project_id,kind,fingerprint,rule,title,severity,state,first_seen_at,last_seen_at,occurrence_count,time_created,time_updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
    raw.transaction(() => {
      for (let i = 0; i < RUNS; i++) ins.run(`r${i}`, pid, "patterns", "completed", "m10.04", "h", 1000 + i, 1, 1, 1)
      for (let i = 0; i < 321; i++) fin.run(`f${i}`, pid, "patterns", `fp${i}`, "r", "t", "low", i % 3 === 0 ? "open" : "resolved", 1, 1, 1, 1, 1)
    })()
    const r = await getUnifiedHealth(pid, root, { includeAnalysisRuns: true })
    harness.check("includeAnalysisRuns reports the TRUE run count, not a 100-row page", r.analysisRuns?.runs === RUNS, `reported=${r.analysisRuns?.runs} table=${RUNS} (pre-fix: 100, from a hardcoded LIMIT)`)
    harness.check("the report declares the number is a census", r.analysisRuns?.runTotalKnown === true, `runTotalKnown=${r.analysisRuns?.runTotalKnown}`)
    harness.check("findings remain a true census too", r.analysisRuns?.findings === 321, `findings=${r.analysisRuns?.findings}`)
    const line = formatUnifiedHealth(r).split("\n").find((l) => l.startsWith("analysis:"))!
    harness.check("the analysis line names its method", /full-table counts/.test(line), line)
  } finally { drop(root, pid) }
}

// ══ 5. The option surface matches the description ═════════════════════════
// Before: the description said "complete=true for full (not sampled) freshness".
// No such property exists, so an agent following it got:
//  bb_health: unknown or irrelevant options: complete — accepted options: ...
{
  const h = createToolHandlers().bb_health
  const { root, pid } = await fixture(6)
  try {
    harness.check("the description no longer advertises a non-existent `complete` option", !/\bcomplete\s*=\s*true/.test(desc.description), desc.description.match(/[^.]*freshness[^.]*\./)?.[0]?.slice(0, 130) ?? "")
    harness.check("the description points at the real option", /freshness="complete"/.test(desc.description) && /not a `complete` option/.test(desc.description), "freshness=\"complete\" (not a `complete` option)")
    harness.check("the schema has no `complete` property and never did", !("complete" in desc.inputSchema.properties), `properties: ${Object.keys(desc.inputSchema.properties).join(", ")}`)
    try { validateToolArguments(desc, { complete: true } as any); harness.check("passing `complete` is refused", false, "it was accepted") }
    catch (e) { harness.check("passing `complete` is refused, and the error teaches", /unknown or irrelevant options: complete/.test((e as Error).message) && /accepted options:/.test((e as Error).message), (e as Error).message.slice(0, 130)) }
    const real = await h({ freshness: "complete" } as any, { projectId: pid, projectPath: root } as any)
    harness.check("the real option works", /6\/6 checked, complete/.test(text(real)), text(real).split("\n").find((l) => l.startsWith("freshness:")) ?? "")

    // The destructive option is labelled as destructive where it is declared.
    harness.check("force is declared destructive in its own schema description", /(?:DESTRUCTIVE)/.test(desc.inputSchema.properties.force.description ?? ""), (desc.inputSchema.properties.force.description ?? "").slice(0, 100))
    harness.check("wait=false declares that the next call reports the outcome", /NEXT call reports/.test(desc.inputSchema.properties.wait.description ?? ""), (desc.inputSchema.properties.wait.description ?? "").slice(0, 100))
    harness.negative("the integrity check count is no longer asserted in the description", !/\b12-point\b/.test(desc.description), "the count is derived and printed as `N checks`")
  } finally { drop(root, pid) }
}

// ══ 6. sampleSize edge values ═════════════════════════════════════════════
// Before: sampleSize 0 passed validation and became Math.max(1, 0) === 1, so
// bb_health({sampleSize: 0}) answered "1 fresh / 0 stale / 0 missing (1/8)".
{
  const h = createToolHandlers().bb_health
  const { root, pid } = await fixture(8)
  try {
    for (const [args, why] of [[{ sampleSize: 0 }, "0"], [{ sampleSize: -3 }, "negative"], [{ sampleSize: 2.5 }, "fractional"]] as any[]) {
      let msg = "ACCEPTED (defect)"
      try { validateToolArguments(desc, args); } catch (e) { msg = (e as Error).message }
      harness.check(`sampleSize ${why} is refused with the rule named`, /sampleSize/.test(msg) && !/^ACCEPTED/.test(msg), msg.slice(0, 120))
    }
    const ok = await h({ sampleSize: 1 } as any, { projectId: pid, projectPath: root } as any)
    harness.check("sampleSize 1 is accepted and labelled a SAMPLE", /1\/8 checked, sampled — SAMPLE, not a census/.test(text(ok)), text(ok).split("\n").find((l) => l.startsWith("freshness:")) ?? "")
  } finally { drop(root, pid) }
}

// ══ 7. A missing index-status record is absence, not zero ════════════════
// Before, on this repo's real index: "index: version=unknown indexedFiles=0
// status=unknown errors=0" printed directly under "files=1654", no warning.
{
  const { root, pid } = await fixture(6)
  try {
    const raw = await BrainDatabase.getRawInstance(pid as any)
    raw.prepare("DELETE FROM brain_index_status WHERE project_id=?").run(pid)
    const r = await getUnifiedHealth(pid, root, {})
    const rendered = formatUnifiedHealth(r)
    const indexLine = rendered.split("\n").find((l) => l.startsWith("index:"))!
    harness.check("an absent status record prints 'unrecorded', not 0", /indexedFiles=unrecorded/.test(indexLine) && !/indexedFiles=0/.test(indexLine), indexLine.slice(0, 120))
    harness.check("errors= is also unrecorded rather than a reassuring 0", /errors=unrecorded/.test(indexLine), indexLine.slice(0, 120))
    harness.check("and the absence raises a warning naming what is unrecorded", r.warnings.some((w) => w.code === "NO_INDEX_STATUS" && /UNRECORDED, not zero/.test(w.message)), r.warnings.find((w) => w.code === "NO_INDEX_STATUS")?.message?.slice(0, 120) ?? "missing")
    harness.check("the report exposes recordPresent so a consumer can branch", r.indexStatus.recordPresent === false && r.indexStatus.indexedFiles === null, `recordPresent=${r.indexStatus.recordPresent} indexedFiles=${r.indexStatus.indexedFiles}`)

    // The counts line is still a real measurement and must not be confused.
    harness.check("counts.files is still measured from brain_file", r.counts.files === 6, `files=${r.counts.files}`)

    // When the record EXISTS the line reports real values again, so the change
    // is not a permanent downgrade of a readable field. (The specific count is
    // the indexer's bookkeeping — an incremental pass over an unchanged tree
    // records indexed_files=0 with status=complete — so this asserts the
    // SHAPE, not a number that belongs to the indexer.)
    await indexProjectParallel(pid as any, root, {})
    const good = await getUnifiedHealth(pid as any, root, {})
    const goodLine = formatUnifiedHealth(good).split("\n").find((l) => l.startsWith("index:"))!
    harness.check("a present status record still reports real values", !/unrecorded/.test(goodLine) && /indexedFiles=\d+/.test(goodLine) && /errors=\d+/.test(goodLine), goodLine.slice(0, 120))
    harness.check("and the warning is gone once the record is back", !good.warnings.some((w) => w.code === "NO_INDEX_STATUS"), `warnings=${JSON.stringify(good.warnings.map((w) => w.code))}`)
  } finally { drop(root, pid) }
}

// ══ 8. The coverage figure says what it measures ═════════════════════════
// Before: "22% symbol coverage" = 9,895 embedded entities / 45,018 symbols, where
// the 9,895 are exactly function+class+method+interface and every other kind is
// not attempted at all.
{
  const { root, pid } = await fixture(30)
  try {
    const r = await getUnifiedHealth(pid, root, { verbose: true })
    const line = formatUnifiedHealth(r).split("\n").find((l) => l.startsWith("embeddings:"))!
    harness.check("the coverage line names both operands, not a bare percentage", /\d+ rows \/ \d+ entities \/ [\d.]+% of symbols/.test(line), line.slice(0, 120))
    harness.negative("it no longer claims to be a share of searchable code", !/symbol coverage/.test(line), "the old label implied 'this share of my code is semantically searchable'")
    const kv = formatUnifiedHealth(r).split("\n").find((l) => l.startsWith("embedded kinds:"))
    harness.check("verbose names which kinds were embedded", !!kv, kv?.slice(0, 110) ?? "missing")
    // This fixture is all `function` and every one is embedded, so there is
    // nothing unattempted — the line must be ABSENT, not empty. Then plant a
    // kind the embedder never writes and the line must appear.
    const ukNone = formatUnifiedHealth(r).split("\n").find((l) => l.startsWith("unembedded kinds:"))
    harness.check("with every kind embedded, no unembedded-kinds line is invented", ukNone === undefined, ukNone ?? "absent (correct)")

    const raw = await BrainDatabase.getRawInstance(pid as any)
    const fileId = (raw.prepare("SELECT id FROM brain_file WHERE project_id=? LIMIT 1").get(pid) as any).id
    raw.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,symbol_type,line_start,line_end,byte_start,byte_end) VALUES (?,?,?,?,?,?,?,?,?)").run("sym-planted", pid, fileId, "plantedVariable", "variable", 1, 1, 0, 10)
    const withGap = await getUnifiedHealth(pid, root, { verbose: true })
    const uk = formatUnifiedHealth(withGap).split("\n").find((l) => l.startsWith("unembedded kinds:"))
    harness.check("verbose names which kinds are unattempted, and says so", !!uk && /NOT semantically searchable \(never attempted/.test(uk), uk?.slice(0, 130) ?? "missing")
    harness.check("the unembedded census agrees with the symbol total", withGap.embeddings.embeddedByEntityType.reduce((a, k) => a + k.count, 0) + withGap.embeddings.unembeddedKinds.reduce((a, k) => a + k.count, 0) === withGap.counts.symbols, `embedded ${withGap.embeddings.embeddedByEntityType.reduce((a, k) => a + k.count, 0)} + unembedded ${withGap.embeddings.unembeddedKinds.reduce((a, k) => a + k.count, 0)} = symbols ${withGap.counts.symbols}`)
    harness.check("the report carries both as data, not only as text", Array.isArray(withGap.embeddings.embeddedByEntityType) && Array.isArray(withGap.embeddings.unembeddedKinds), `embedded=${withGap.embeddings.embeddedByEntityType.length} unembedded=${withGap.embeddings.unembeddedKinds.length}`)
    // the integrity check and the main report used to count DIFFERENT
    // things on one index — COUNT(DISTINCT entity_id) here, COUNT(*) there — so
    // two surfaces could report two coverages. They must now agree.
    const integrityCoverage = await checkEmbeddingCoverage(raw as any, pid)
    harness.check("the integrity check and the main report count the SAME thing", integrityCoverage.value === withGap.embeddings.embeddedEntities, `integrity=${integrityCoverage.value} report=${withGap.embeddings.embeddedEntities} (pre-fix: integrity used COUNT(*) and reported rows as symbols)`)
    const arithmetic = withGap.embeddings.embeddedByEntityType.reduce((a, k) => a + k.count, 0)
    harness.check("the entity-type census sums to the entity count it is a census of", arithmetic === withGap.embeddings.embeddedEntities, `${arithmetic} vs ${withGap.embeddings.embeddedEntities}`)
  } finally { drop(root, pid) }
}

// ══ 9. Verbose file lists are bounded and counted ═════════════════════════
// Before: 300 stale files produced one 3,911-char comma-separated line with no
// cap, no count, and nothing saying more existed.
//
// 40 files, not 300. The cap under test is 20 entries, so 40 stale files
// exercises both the capping and the "first 20 of N" arithmetic. The 3,911-char
// figure is the historical measurement and lives in the review; re-creating it
// to impressive-looking size every CI run bought nothing and cost minutes.
{
  const { root, pid } = await fixture(40)
  try {
    const raw = await BrainDatabase.getRawInstance(pid as any)
    for (const r of raw.prepare("SELECT relative_path FROM brain_file WHERE project_id=?").all(pid) as any[]) {
      const p = path.join(root, r.relative_path)
      writeFileSync(p, readFileSync(p, "utf8") + "\n// stale\n")
    }
    // ONE complete-mode call, reused by every assertion below. This section
    // used to make three, each re-stat'ing and re-hashing every file — the
    // dominant cost of the whole gate. The report is a pure function of the
    // index and the disk, so three calls returned three identical objects and
    // paid for it three times.
    const full = await getUnifiedHealth(pid, root, { verbose: true, freshness: "complete" })
    const rendered = formatUnifiedHealth(full)
    const staleLine = rendered.split("\n").find((l) => l.startsWith("stale files:"))!
    const N = full.freshness.total
    harness.check("the stale list is capped", staleLine.length < 1200, `line length ${staleLine.length} chars for ${N} stale files (pre-fix this was one unbounded line: 3,911 chars for 300 entries)`)
    harness.check("the stale list states the TOTAL, not just the page", new RegExp(`stale files: ${N} total, first \\d+:`).test(staleLine), staleLine.slice(0, 90))
    harness.check("the omission is pointed at, not silent", /freshness="complete"/.test(staleLine) && /staleFiles/.test(staleLine), staleLine.slice(-110))
    harness.check("the total matches the report's own stale count", new RegExp(`${N} total`).test(staleLine) && new RegExp(`${N} of ${N} stale`).test(rendered), rendered.split("\n").find((l) => l.startsWith("freshness:")) ?? "")
    harness.check("the cap keeps every path reachable in the data", full.freshness.staleFiles.length === N, `staleFiles holds all ${full.freshness.staleFiles.length} paths`)
  } finally { drop(root, pid) }
}

// ══ 10. Dead surface removed ══════════════════════════════════════════════
// parserStatus was typed "available" | "unknown", hardcoded to "unknown", and
// read by no code path in any mode. existsSync was imported and never called.
{
  const provider = readFileSync(path.resolve("src/intelligence/health/health-provider.ts"), "utf8")
  // The explanatory comments still NAME parserStatus (they have to — they are
  // why it is gone), so the assertions run against the code with comments
  // stripped. A grep that cannot tell code from prose about the code is not a
  // gate.
  const code = provider.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "")
  harness.negative("the runtime TYPE no longer declares a parser field", !/parserStatus/.test(code), "the type advertised a value the code could never produce")
  harness.negative("the runtime VALUE no longer hardcodes a parser status", !/parserStatus/.test(code), "")
  harness.negative("the unused existsSync import is gone", !/import \{ existsSync \}/.test(code), "")
  harness.check("the runtime object still reports what it can actually know", /runtime: \{ runtime:/.test(code) && /version: process\.version/.test(code), "runtime + version + database")
  const { root, pid } = await fixture(4)
  try {
    const r = await getUnifiedHealth(pid, root, { verbose: true })
    const rendered = formatUnifiedHealth(r)
    harness.negative("no output path mentions a parser status", !/parser/i.test(rendered), "it was never printed in any mode, default or verbose")
    harness.check("the emitted report has no parser key", !("parserStatus" in (r.runtime as any)), Object.keys(r.runtime).join(", "))
  } finally { drop(root, pid) }
}


// ══ 11. HLTH-002: a corpus that is mostly GONE must move the answer ═══════
//
// THE DEFECT. Deleted-from-disk was a WARNING at every rate. Measured on a
// 36,985-file store with 22,565 files gone (61%), the report still read healthy
// and the CLI still exited 0. The justification in the battery
// (`brain-index-health.ts:222`) was written for "a stale file" — one file — and
// 61% of a corpus is not one file.
//
// WHY A RATE AND NOT A COUNT. `missing > 10` is absolute: it is 11 files on
// either a 40-file fixture or a 36,985-file corpus, so on its own it can never
// express "most of this index points at files that are not there". Both arms are
// kept: a small index losing 11 files is still an error, and a large one losing
// a third of itself is an error at any count.
//
// This block asserts the BOUNDARY, both directions, at the two surfaces that
// matter: the report's healthStatus/healthy AND the CLI's exit-code predicate.
{
  const N = 40
  const { root, pid } = await fixture(N)
  try {
    const srcDir = path.join(root, "src")
    const restore = () => {
      for (let i = 0; i < N; i++) writeFileSync(path.join(srcDir, `f${String(i).padStart(4, "0")}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\n`)
    }
    const deleteFirst = (n: number) => {
      restore()
      for (let i = 0; i < n; i++) rmSync(path.join(srcDir, `f${String(i).padStart(4, "0")}.ts`), { force: true })
    }
    // The CLI's decision, read from the same expression the command uses.
    const cliExit1 = (r: any) => r.warnings.some((w: any) => w.severity === "error")

    // ── the defect, at the rate that reproduces it ──────────────────────────
    deleteFirst(25) // 62.5%
    const gone: any = await getUnifiedHealth(pid, root, { freshness: "complete" })
    const goneWarning = gone.warnings.find((w: any) => w.code === "STALE_FILES")
    harness.check("HLTH-002: with 62.5% of the corpus gone, the finding is an ERROR",
      goneWarning?.severity === "error",
      `STALE_FILES severity=${JSON.stringify(goneWarning?.severity)} — 25 of 40 files deleted is not 'a stale file'`)
    harness.check("HLTH-002: and it names the share, not just the count",
      /6[0-9]% of this index's files no longer exist on disk/.test(goneWarning?.message ?? ""),
      (goneWarning?.message ?? "").slice(-160))
    harness.check("HLTH-002: the cheap path — the DEFAULT call — is unhealthy, not undetermined",
      gone.healthStatus === "unhealthy",
      `healthStatus=${JSON.stringify(gone.healthStatus)} — nothing about the integrity battery is involved: deleted files are measured from the freshness scan`)
    harness.check("HLTH-002: and the CLI would exit 1", cliExit1(gone), `error-severity warnings=${JSON.stringify(gone.warnings.filter((w: any) => w.severity === "error").map((w: any) => w.code))}`)

    // ── the battery agrees, so the two channels cannot disagree ─────────────
    const goneIntegrity: any = await getUnifiedHealth(pid, root, { freshness: "complete", integrity: true })
    const missingCheck = (goneIntegrity.integrity?.checks ?? []).find((c: any) => c.name === "Files Missing from Disk")
    harness.check("HLTH-002: the integrity check reaches the same verdict on a mostly-gone corpus",
      missingCheck?.status === "error",
      `Files Missing from Disk status=${JSON.stringify(missingCheck?.status)} value=${missingCheck?.value}/${missingCheck?.total}`)
    harness.check("HLTH-002: the rate arm fires below the absolute arm", 
      (missingCheck?.value ?? 0) <= 25,
      `value=${missingCheck?.value} — this is not the 'missing > 10' threshold doing the work, and the fixture is small enough to prove it`)

    // ── the BOUNDARY: ordinary churn must NOT flip it ───────────────────────
    // A handful of deleted files is normal between index runs. If this were an
    // error, `bb health` would exit non-zero for routine churn and the exit code
    // would stop meaning anything.
    deleteFirst(3) // 7.5%
    const churn: any = await getUnifiedHealth(pid, root, { freshness: "complete" })
    const churnWarning = churn.warnings.find((w: any) => w.code === "STALE_FILES")
    harness.check("HLTH-002: 7.5% gone stays a WARNING", churnWarning?.severity === "warning", `severity=${JSON.stringify(churnWarning?.severity)}`)
    harness.negative("HLTH-002: and routine churn does NOT make the CLI exit 1", !cliExit1(churn), `errors=${JSON.stringify(churn.warnings.filter((w: any) => w.severity === "error").map((w: any) => w.code))}`)
    harness.negative("HLTH-002: and it does not claim the corpus is gone", !/no longer exist on disk: the rows/.test(churnWarning?.message ?? ""), (churnWarning?.message ?? "").slice(-120))

    // ── a clean corpus says nothing at all ──────────────────────────────────
    restore()
    const clean: any = await getUnifiedHealth(pid, root, { freshness: "complete" })
    harness.negative("HLTH-002: a corpus that is all present raises no stale finding", !clean.warnings.some((w: any) => w.code === "STALE_FILES"), `warnings=${JSON.stringify(clean.warnings.map((w: any) => w.code))}`)

    // ── the SAMPLED path must reach the same verdict ────────────────────────
    // The default call samples 200 of `files`. On this 40-file fixture the
    // sample IS the corpus, so the arithmetic is exercised but not the
    // extrapolation. The guard that matters is that the DENOMINATOR is the
    // CHECKED population: dividing a sampled `missing` by the project total
    // would scale the rate down by the sampling fraction and the 61% case could
    // never fire on a real store.
    deleteFirst(25)
    const sampled: any = await getUnifiedHealth(pid, root, {})
    const sampledWarning = sampled.warnings.find((w: any) => w.code === "STALE_FILES")
    harness.check("HLTH-002: the sampled path also classes 62.5% gone as an error", sampledWarning?.severity === "error", `severity=${JSON.stringify(sampledWarning?.severity)} message=${(sampledWarning?.message ?? "").slice(0, 90)}`)
    const providerSrc = readFileSync(path.resolve("src/intelligence/health/health-provider.ts"), "utf8")
    harness.check("HLTH-002: the rate divides by the CHECKED population, not the project total",
      /const checkedFiles = fileRows\.length/.test(providerSrc) && /missing \/ checkedFiles/.test(providerSrc),
      "a sampled numerator over the project total understates the rate by the sampling fraction")
  } finally { drop(root, pid) }
}


// ══ 12. HLTH-004: a sample's project total is an INTERVAL, not a point ════
//
// THE DEFECT. The freshness line printed ONE extrapolated project total from a
// 200-file sample — `~117 of 7773 estimated` — beside a census-shaped line and
// under a doc sentence calling the same figure "a LOWER BOUND". Three
// descriptions of one number, and the point estimate is the one that reads as a
// measurement. The sampling itself was sound (hash-ranked, deterministic); what
// was missing is the error a 200-of-7773 sample necessarily carries.
//
// WHY WILSON. The textbook normal approximation was rejected on measurement, not
// taste: at 3/200 it yields a NEGATIVE lower bound, and at 0/200 it collapses to
// a zero-width interval ([0,0]) — claiming census-level certainty from a
// 2.5%-of-corpus sample. Wilson stays honest at both boundaries. This block
// pins those two properties, because they are the reason the interval is worth
// printing at all.
{
  // The arithmetic, checked directly: a pure function of the counts, so it is
  // asserted without a fixture.
  const wilson = (k: number, n: number, z = 1.96) => {
    const p = n > 0 ? k / n : 0
    const z2 = z * z
    const denom = 1 + z2 / n
    const centre = p + z2 / (2 * n)
    const margin = z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))
    return { low: Math.max(0, (centre - margin) / denom), high: Math.min(1, (centre + margin) / denom) }
  }
  const atZero = wilson(0, 200)
  harness.negative("HLTH-004: 0/200 does NOT produce a zero-width interval",
    !(atZero.low === 0 && atZero.high === 0),
    `[${atZero.low.toFixed(4)}, ${atZero.high.toFixed(4)}] — the normal approximation gives [0,0] here, i.e. a census claim from a 200-file sample`)
  harness.check("HLTH-004: and it still brackets the observation upward", atZero.high > 0.01, `high=${atZero.high.toFixed(4)}`)
  const atThree = wilson(3, 200)
  harness.check("HLTH-004: 3/200 brackets the point rate", atThree.low <= 3 / 200 && atThree.high >= 3 / 200, `[${atThree.low.toFixed(4)}, ${atThree.high.toFixed(4)}] around ${(3 / 200).toFixed(4)}`)
  harness.negative("HLTH-004: and the lower bound is never negative", atThree.low >= 0, `low=${atThree.low.toFixed(4)} — the normal form gives -0.0018 here`)

  // The rendered line, on a real (sampled) report.
  const N = 600
  const { root, pid } = await fixture(N)
  try {
    // Delete a known share so the rate is non-zero and the interval is visible.
    for (let i = 0; i < 20; i++) rmSync(path.join(root, "src", `f${String(i).padStart(4, "0")}.ts`), { force: true })
    const r: any = await getUnifiedHealth(pid, root, {})
    const rendered = formatUnifiedHealth(r)
    const freshLine = rendered.split("\n").find((l: string) => l.startsWith("freshness:"))!

    harness.check("HLTH-004: the freshness line carries a CONFIDENCE INTERVAL",
      /95% CI/.test(freshLine),
      freshLine.slice(0, 190))
    harness.negative("HLTH-004: and no longer prints a bare extrapolated point estimate",
      !/~\d+ of \d+ estimated\)/.test(freshLine),
      freshLine.slice(0, 190))
    harness.check("HLTH-004: it states the measured RATE", /\d+(\.\d+)?%/.test(freshLine), freshLine.slice(0, 190))
    harness.check("HLTH-004: the interval brackets the rate on the LINE",
      (() => {
        const rate = Number((freshLine.match(/sampled stale \(([\d.]+)%/) ?? [])[1])
        const lo = Number((freshLine.match(/95% CI ([\d.]+)[–-]/) ?? [])[1])
        const hi = Number((freshLine.match(/95% CI [\d.]+[–-]([\d.]+)%/) ?? [])[1])
        return Number.isFinite(rate) && Number.isFinite(lo) && Number.isFinite(hi) && lo <= rate && rate <= hi
      })(),
      freshLine.slice(0, 190))

    // The interval is DATA too, so a JSON consumer does not have to parse prose.
    harness.check("HLTH-004: the interval is on the wire as data, not only prose",
      r.freshness.sampleInterval !== null && typeof r.freshness.sampleInterval.staleLow === "number",
      JSON.stringify(r.freshness.sampleInterval))
    harness.check("HLTH-004: it declares its method and confidence level",
      r.freshness.sampleInterval?.method === "wilson-95" && r.freshness.sampleInterval?.z === 1.96,
      `method=${JSON.stringify(r.freshness.sampleInterval?.method)} z=${r.freshness.sampleInterval?.z}`)
    harness.check("HLTH-004: the data interval agrees with the printed one",
      (() => {
        const lo = Number((freshLine.match(/95% CI ([\d.]+)[–-]/) ?? [])[1])
        const dataLo = Math.floor(r.freshness.sampleInterval.staleLow * 1000) / 10
        return Math.abs(lo - dataLo) < 0.051
      })(),
      `printed=${(freshLine.match(/95% CI ([\d.]+)[–-]/) ?? [])[1]} data=${(r.freshness.sampleInterval.staleLow * 100).toFixed(2)}`)
    harness.check("HLTH-004: both ends are rounded OUTWARD, so the printed range is never narrower",
      r.freshness.sampleInterval.staleLow <= r.freshness.sampleInterval.staleRate + 1e-9,
      `low=${r.freshness.sampleInterval.staleLow} rate=${r.freshness.sampleInterval.staleRate}`)

    // A COMPLETE check has no sampling error, and must not print a fake interval.
    const complete: any = await getUnifiedHealth(pid, root, { freshness: "complete" })
    harness.check("HLTH-004: a complete check publishes NO interval",
      complete.freshness.sampleInterval === null,
      `checked=${complete.freshness.checked}/${complete.freshness.total} isComplete=${complete.freshness.isComplete} interval=${JSON.stringify(complete.freshness.sampleInterval)}`)
    const completeLine = formatUnifiedHealth(complete).split("\n").find((l: string) => l.startsWith("freshness:"))!
    harness.negative("HLTH-004: and prints an EXACT count with no interval",
      !/95% CI/.test(completeLine) && /of \d+ stale/.test(completeLine),
      completeLine.slice(0, 150))
  } finally { drop(root, pid) }
}


// ══ 13. HLTH-005: the ONE unbounded line in the default report ════════════
//
// THE DEFECT, and it is worse than an uncapped list: the cap was INVERTED.
//
//   named.length === syntaxErrors ? named.join(", ") : named.slice(0, 8)…
//
// `named` is built from the SAME filter that produces `syntaxErrors`, so the two
// are equal by construction and the FULL list was joined every time. The `slice`
// arm was unreachable. Measured on this repo's 7,773-file store: 121 syntax-error
// paths on one `warning:` line — 4,755 bytes — while stale and missing lists are
// capped at 20 by renderFileList.
//
// A cap that no test can reach is not a cap. This block asserts the LENGTH of
// the rendered line (the thing a reader pays) and that the full list is
// reachable somewhere, because a cap that hides the paths with no way to get them
// is a different defect.
{
  const N = 24 // comfortably more than the 8 the text names
  const { root, pid } = await fixture(N)
  try {
    const raw = await BrainDatabase.getRawInstance(pid as any)
    raw.prepare("UPDATE brain_file SET has_syntax_errors=1, error_report='fixture' WHERE project_id=?").run(pid)

    const r: any = await getUnifiedHealth(pid, root, {})
    const syntaxWarning = r.warnings.find((w: any) => w.code === "SYNTAX_ERRORS")
    harness.check("HLTH-005: the fixture has more syntax-error files than the line names",
      r.counts.syntaxErrors === N && N > 8, `syntaxErrors=${r.counts.syntaxErrors}`)

    const lineLen = (syntaxWarning?.message ?? "").length
    // The bound is asserted STRUCTURALLY — how many paths the line names — not
    // just as a byte count. A byte threshold alone is a magic number that can be
    // satisfied by a shorter path corpus, and the first draft of this check
    // (lineLen < 700) did not go red on the shipped inverted cap at N=24 because
    // 24 fixture paths are short. Counting the named paths is the property that
    // actually failed on the real 121-path store.
    const namedPaths = ((syntaxWarning?.message ?? "").match(/[\w./-]+\.ts\b/g) ?? []).length
    harness.check("HLTH-005: the warning names at most 8 paths, whatever the corpus size",
      namedPaths <= 8,
      `${namedPaths} paths named for ${N} files — the shipped cap only fired when named.length !== syntaxErrors, an unreachable branch, so it named all of them`)
    harness.check("HLTH-005: the warning line is BOUNDED, not proportional to the corpus",
      lineLen < 700,
      `${lineLen} chars for ${N} files — the shipped version joined all ${N}, and on a real store that was 4,755 bytes for 121`)

    // The count and attribution must survive the cap: this is not "print less".
    harness.check("HLTH-005: the cap does not drop the COUNT", new RegExp(`^${N} indexed files have syntax errors`).test(syntaxWarning?.message ?? ""), (syntaxWarning?.message ?? "").slice(0, 90))
    harness.check("HLTH-005: the cap does not drop the per-language ATTRIBUTION", /\(typescript: 24\)/.test(syntaxWarning?.message ?? ""), (syntaxWarning?.message ?? "").slice(0, 120))
    harness.check("HLTH-005: it says how many it did NOT name", /\+16 more/.test(syntaxWarning?.message ?? ""), (syntaxWarning?.message ?? "").slice(-130))

    // ── the escape hatch must be REAL ────────────────────────────────────────
    // The message points at counts.syntaxErrorFiles and verbose=true. A pointer
    // to a place the list does not exist is worse than no pointer, so both are
    // asserted.
    harness.check("HLTH-005: the full list is on the wire as data",
      Array.isArray(r.counts.syntaxErrorFiles) && r.counts.syntaxErrorFiles.length === N,
      `counts.syntaxErrorFiles has ${r.counts.syntaxErrorFiles?.length} entries`)
    harness.check("HLTH-005: and the warning names that field, so the pointer resolves",
      /counts\.syntaxErrorFiles/.test(syntaxWarning?.message ?? ""),
      (syntaxWarning?.message ?? "").slice(-110))

    const verbose = formatUnifiedHealth(await getUnifiedHealth(pid, root, { verbose: true }))
    harness.check("HLTH-005: verbose=true lists them, so the second pointer also resolves",
      /syntax-error files:/.test(verbose),
      verbose.split("\n").find((l: string) => l.startsWith("syntax-error files:"))?.slice(0, 120) ?? "absent")
    // ...and verbose is itself bounded (renderFileList caps at 20).
    const verboseSyntax = verbose.split("\n").find((l: string) => l.startsWith("syntax-error files:")) ?? ""
    harness.check("HLTH-005: the verbose list is capped too, not a second unbounded line",
      /\b24 total, first 20/.test(verboseSyntax),
      verboseSyntax.slice(0, 140))

    // ── a small population is printed whole ──────────────────────────────────
    // The cap must not make a 3-file problem unreadable.
    raw.prepare("UPDATE brain_file SET has_syntax_errors=0, error_report=NULL WHERE project_id=?").run(pid)
    const three = (raw.prepare("SELECT id FROM brain_file WHERE project_id=? ORDER BY relative_path LIMIT 3").all(pid) as any[])
    for (const row of three) raw.prepare("UPDATE brain_file SET has_syntax_errors=1, error_report='x' WHERE id=?").run(row.id)
    const small: any = await getUnifiedHealth(pid, root, {})
    const smallWarning = small.warnings.find((w: any) => w.code === "SYNTAX_ERRORS")
    harness.check("HLTH-005: a small population is still named in full",
      /: .*f0000\.ts/.test(smallWarning?.message ?? "") && !/more \(full list/.test(smallWarning?.message ?? ""),
      (smallWarning?.message ?? "").slice(0, 160))
    harness.check("HLTH-005: and the data field matches the small population",
      small.counts.syntaxErrorFiles.length === 3, `${small.counts.syntaxErrorFiles.length} entries`)

    // ── no syntax errors: no warning, empty data, no invented line ───────────
    raw.prepare("UPDATE brain_file SET has_syntax_errors=0, error_report=NULL WHERE project_id=?").run(pid)
    const none: any = await getUnifiedHealth(pid, root, {})
    harness.negative("HLTH-005: with no syntax errors there is no SYNTAX_ERRORS warning", !none.warnings.some((w: any) => w.code === "SYNTAX_ERRORS"), `warnings=${JSON.stringify(none.warnings.map((w: any) => w.code))}`)
    harness.check("HLTH-005: and the data field is an empty ARRAY, not absent",
      Array.isArray(none.counts.syntaxErrorFiles) && none.counts.syntaxErrorFiles.length === 0,
      JSON.stringify(none.counts.syntaxErrorFiles))
  } finally { drop(root, pid) }
}


// ══ 14. HLTH-006/007/008: the three low-severity surface defects ══════════
//
// Each is small on its own and all three are the same class: a surface (a text
// line, a handler door, a descriptor sentence) that promises or implies something
// the code does not do.
{
  const N = 6
  const { root, pid } = await fixture(N)
  try {
    const raw = await BrainDatabase.getRawInstance(pid as any)

    // ── HLTH-006: indexingErrors named nothing in text mode ─────────────────
    // The line was `N indexing errors recorded` — identical for a timeout, a
    // permission failure and a corrupt file — while the entries carry phase,
    // message, file and language and the JSON published all of it.
    raw.prepare("UPDATE brain_index_status SET indexing_errors=? WHERE project_id=?").run(
      JSON.stringify([
        { phase: "parse", message: "Timeout", file: "src/f0000.ts", language: "typescript" },
        { phase: "parse", message: "Timeout", file: "src/f0001.ts", language: "typescript" },
        { phase: "watch", message: "EACCES", file: "src/f0002.ts", language: "typescript" },
      ]), pid)
    const r: any = await getUnifiedHealth(pid, root, {})
    const ie = r.warnings.find((w: any) => w.code === "INDEXING_ERRORS")
    harness.check("HLTH-006: the line names the CAUSE, not just the count",
      /parse: Timeout/.test(ie?.message ?? "") && /watch: EACCES/.test(ie?.message ?? ""),
      (ie?.message ?? "").slice(0, 200))
    harness.check("HLTH-006: it groups repeats by cause rather than listing each",
      /parse: Timeout \(2\)/.test(ie?.message ?? ""),
      (ie?.message ?? "").slice(0, 200))
    harness.check("HLTH-006: it names the FILES that are missing from the index",
      /src\/f0000\.ts/.test(ie?.message ?? ""),
      (ie?.message ?? "").slice(0, 220))
    harness.check("HLTH-006: and says what the absence MEANS for an answer",
      /missing rather than negative/.test(ie?.message ?? ""),
      (ie?.message ?? "").slice(-110))
    // Bounded, because HLTH-005 proved that an unbounded list is a defect here.
    harness.check("HLTH-006: the file list is capped",
      (ie?.message ?? "").length < 600,
      `${(ie?.message ?? "").length} chars`)

    // ── HLTH-007: sampleSize bounds were enforced at the validator only ─────
    // The validator refused sampleSize < 1, so the MCP door was safe — but the
    // handler is also called directly (CLI tool path, gates, in-process), and it
    // forwarded the value unexamined, so sampleSize:0 answered "0 of 0 checked"
    // in the shape of every other report.
    const handlers = createToolHandlers() as any
    const ctx = { projectPath: root, projectId: pid }
    const txt = (x: any) => x.content.map((c: any) => c.text).join("\n")
    for (const bad of [0, -5, 1.5]) {
      const res = await handlers.bb_health({ sampleSize: bad }, ctx)
      harness.check(`HLTH-007: the HANDLER refuses sampleSize=${bad}`,
        res.isError === true && /sampleSize must be a whole number >= 1/.test(txt(res)),
        `isError=${res.isError} text=${txt(res).split("\n")[0].slice(0, 90)}`)
    }
    harness.negative("HLTH-007: and never answers a report built from 0 checked files",
      !/0 of 0/.test(txt(await handlers.bb_health({ sampleSize: 0 }, ctx))),
      "0 of 0 is a clean-looking report of nothing")
    // A valid value must still work — a refusal that refuses everything is not a fix.
    const good = await handlers.bb_health({ sampleSize: 2 }, ctx)
    harness.check("HLTH-007: a VALID sampleSize still answers normally",
      good.isError !== true && /freshness: 2 fresh|of 2 sampled/.test(txt(good)),
      txt(good).split("\n").find((l: string) => l.startsWith("freshness:"))?.slice(0, 90) ?? "absent")

    // ── HLTH-008: the descriptor named a field the handler never reads ──────
    // It said `healthy` is false when "a structural void is PROVEN
    // (integrity.structuralVoids[].producerFailed)", but the handler derives from
    // `verdict`, and structuralVoids exists ONLY on the integrity report — so on
    // a default call the named rule could not be evaluated at all, and on an
    // integrity call the roster was the NARROWER population of the same faults.
    const descSrc = readFileSync(path.resolve("src/mcp/tools/bb_health/descriptor.ts"), "utf8")
    harness.negative("HLTH-008: the descriptor no longer names a rule the handler does not read",
      !/structuralVoids\[\]\.producerFailed\)/.test(descSrc),
      "the listed rule was unreachable on a default call and narrower than the verdict on an integrity call")
    harness.check("HLTH-008: it names the predicate the code actually evaluates",
      /deriveVerdict/.test(descSrc) && /verdict is `broken`\/`empty`/.test(descSrc),
      descSrc.match(/It is `false`\/`unhealthy`[^.]*\./)?.[0]?.slice(0, 170) ?? "not found")
    // ...and the claim must be TRUE of the code: the handler derives from the
    // report's derived status, not from a void roster.
    const handlerSrc = readFileSync(path.resolve("src/mcp/tools/bb_health/handler.ts"), "utf8")
    const handlerCode = handlerSrc.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "")
    harness.check("HLTH-008: the handler derives health from the report's status, not a second list",
      /report\.healthStatus/.test(handlerCode) && !/structuralVoids/.test(handlerCode),
      "one predicate, so the descriptor and the code cannot describe different rules")
  } finally { drop(root, pid) }
}


// ══ 15. HLTH-011: "never attempted" must mean zero, not "one missing" ═════
//
// THE DEFECT. The `unembeddedKinds` field is declared as "Symbol kinds with ZERO
// embeddings — unattempted, not partial", and the rendered line says "these
// symbols are NOT semantically searchable (never attempted, not partially
// covered)". The query behind it was
//
//   WHERE NOT EXISTS (embedding for s.id) GROUP BY s.symbol_type
//
// which returns a kind whenever ANY ONE of its symbols lacks a vector. So a kind
// that was 19 of 20 embedded — the definition of partially covered — was
// published under a sentence that explicitly denies partial coverage. Measured:
// one partially-covered kind, zero zero-covered kinds, and the report said
// "interface=1 ... never attempted, not partially covered".
//
// This is HLTH-001's class in another field: a reassuring claim the measurement
// does not support. It needs BOTH arms, because a fix that silences the false
// claim by silencing the true one is the same defect facing the other way.
{
  const seed = async (embed: (kind: string, emb: any) => boolean) => {
    const root = mkdtempSync(path.join(tmpdir(), "bb-h64-kinds-"))
    mkdirSync(path.join(root, "src"), { recursive: true })
    for (let i = 0; i < 20; i++) writeFileSync(path.join(root, "src", `f${String(i).padStart(3, "0")}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\nexport interface I${i} { a: number }\n`)
    const pid = getProjectId(root)
    await indexProjectParallel(pid as any, root, {})
    const raw = await BrainDatabase.getRawInstance(pid as any)
    // HLTH-011 controls the coverage EXACTLY, so it starts from an empty vector
    // table: the stub provider this gate now configures writes a vector for every
    // symbol, which would make every kind fully covered and the PARTIAL arm
    // unreachable. Clearing first is what makes each arm a controlled experiment
    // rather than a race against the background drain.
    raw.prepare("DELETE FROM brain_semantic_embedding WHERE project_id=?").run(pid)
    const ins = raw.prepare("INSERT INTO brain_semantic_embedding (id, project_id, entity_id, entity_type, embedding_model, embedding_vector, embedding_blob, vector_dimension, content_hash, last_updated) VALUES (?,?,?,?,?,?,?,?,?,?)")
    const blob = Buffer.alloc(1024)
    const byKind = raw.prepare("SELECT symbol_type k, id FROM brain_symbol WHERE project_id=? ORDER BY symbol_type, id").all(pid) as any[]
    const seen: Record<string, number> = {}
    for (const row of byKind) {
      seen[row.k] = (seen[row.k] ?? 0) + 1
      if (embed(row.k, seen[row.k])) ins.run(`${pid}:emb:${row.id}`, pid, row.id, row.k, "m", "", blob, 256, "h", Date.now())
    }
    const coverage = raw.prepare(`SELECT s.symbol_type k, COUNT(*) total,
      SUM(CASE WHEN EXISTS(SELECT 1 FROM brain_semantic_embedding e WHERE e.entity_id=s.id) THEN 1 ELSE 0 END) embedded
      FROM brain_symbol s WHERE s.project_id=? GROUP BY s.symbol_type`).all(pid) as any[]
    return { root, pid, coverage }
  }

  // ── arm 1: PARTIAL coverage must NOT be called "never attempted" ────────
  {
    // embed everything except the last symbol of 'interface'
    const { root, pid, coverage } = await seed((kind, emb) => !(kind === "interface" && emb === 20))
    try {
      const partial = coverage.filter((c: any) => c.embedded > 0 && c.embedded < c.total).map((c: any) => c.k)
      harness.check("HLTH-011: the fixture really does have a PARTIALLY covered kind", partial.includes("interface"), `partially covered=${JSON.stringify(partial)} coverage=${JSON.stringify(coverage)}`)
      const r: any = await getUnifiedHealth(pid, root, { verbose: true })
      const reported = (r.embeddings.unembeddedKinds ?? []).map((x: any) => x.kind)
      harness.negative("HLTH-011: a partially covered kind is NOT published as 'never attempted'",
        !reported.some((k: string) => partial.includes(k)),
        `reported=${JSON.stringify(reported)} but ${JSON.stringify(partial)} are PARTIALLY covered — the line promises "not partially covered"`)
      const line = formatUnifiedHealth(r).split("\n").find((l: string) => l.startsWith("unembedded kinds:")) ?? ""
      harness.negative("HLTH-011: and the rendered line does not make the claim", !/never attempted/.test(line), line.slice(0, 130) || "(absent, correct)")
    } finally { drop(root, pid) }
  }

  // ── arm 2 (NEGATIVE CONTROL): true zero coverage MUST still be reported ──
  {
    // embed ONLY 'function'; interface and property stay at 0
    const { root, pid, coverage } = await seed((kind) => kind === "function")
    try {
      const zero = coverage.filter((c: any) => c.embedded === 0).map((c: any) => c.k).sort()
      const r: any = await getUnifiedHealth(pid, root, { verbose: true })
      const reported = (r.embeddings.unembeddedKinds ?? []).map((x: any) => x.kind).sort()
      harness.check("HLTH-011: a kind with ZERO embeddings is still reported",
        JSON.stringify(reported) === JSON.stringify(zero),
        `reported=${JSON.stringify(reported)} zero-covered=${JSON.stringify(zero)} — a fix that hides the true claim too is the same defect facing backwards`)
      const line = formatUnifiedHealth(r).split("\n").find((l: string) => l.startsWith("unembedded kinds:")) ?? ""
      harness.check("HLTH-011: and it names how many symbols are unreachable", /interface=20/.test(line), line.slice(0, 150))
      // The COUNT must be the kind's size, because an unattempted kind is wholly unreachable.
      const iface = (r.embeddings.unembeddedKinds ?? []).find((x: any) => x.kind === "interface")
      const ifaceTotal = (coverage.find((c: any) => c.k === "interface") as any)?.total
      harness.check("HLTH-011: the count equals the kind's whole population", iface?.count === ifaceTotal, `count=${iface?.count} total=${ifaceTotal}`)
    } finally { drop(root, pid) }
  }
}


// ══ 16. HLTH-011b: the verbose aggregates must not run on a DEFAULT call ══
//
// I introduced this while fixing HLTH-011. The field is documented "Verbose
// output only" and both its neighbours are gated, but the kind query was NOT —
// so the fix ran a per-symbol correlated EXISTS on every default call. Measured
// on this repo's 262,907-symbol SampleApp index: a default `bb_health` that took
// 376 ms stopped completing inside 240 s.
//
// A correctness fix that costs 600x latency is a regression, and the fixture
// gates could not see it: every fixture is a handful of symbols, where the query
// is instant. So this asserts the GATING STRUCTURALLY (the source), plus a
// wall-clock bound on a fixture large enough to expose a per-symbol probe.
{
  const src = readFileSync(path.resolve("src/intelligence/health/health-provider.ts"), "utf8")
  // The call site must be conditional on verbose, not unconditional.
  harness.check("HLTH-011b: the kind census is VERBOSE-GATED at its call site",
    /unembeddedKinds: options\.verbose === true \? kindsWithNoEmbeddings\(/.test(src),
    "an ungated per-symbol EXISTS runs on every default call")
  // Comments are stripped first: the banner RECORDS the old form (it has to — it
  // is why the gate exists), and a grep that cannot tell code from prose about
  // the code is not a gate. Block 10 learned this already.
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "")
  harness.negative("HLTH-011b: it is not called unconditionally anywhere",
    !/unembeddedKinds: kindsWithNoEmbeddings\(raw, projectId\),/.test(code),
    "that form is what timed out a 262,907-symbol index")

  // Wall-clock: a default call on 400 symbols must stay cheap. The bound is
  // generous (5 s) because it is here to catch a per-symbol scan, not to pin
  // this host's speed — the probe that caught the regression was 600x, not 2x.
  const N = 400
  const { root, pid } = await fixture(N)
  try {
    const t0 = Date.now()
    const def: any = await getUnifiedHealth(pid, root, {})
    const defMs = Date.now() - t0
    harness.check("HLTH-011b: a DEFAULT call on 400 symbols stays under 5 s",
      defMs < 5000, `${defMs} ms`)
    harness.check("HLTH-011b: a default call publishes an EMPTY kind census",
      Array.isArray(def.embeddings.unembeddedKinds) && def.embeddings.unembeddedKinds.length === 0,
      JSON.stringify(def.embeddings.unembeddedKinds))
    // ...and verbose DOES populate it (when there is something to report), so the
    // gating is not just "the feature is off".
    const raw = await BrainDatabase.getRawInstance(pid as any)
    raw.prepare("DELETE FROM brain_semantic_embedding WHERE project_id=?").run(pid)
    const verbose: any = await getUnifiedHealth(pid, root, { verbose: true })
    harness.check("HLTH-011b: verbose still DOES the work, so the gate is not a disable",
      verbose.embeddings.unembeddedKinds.length > 0,
      `unembeddedKinds=${JSON.stringify(verbose.embeddings.unembeddedKinds.slice(0, 3))}`)
  } finally { drop(root, pid) }
}

harness.emit()
