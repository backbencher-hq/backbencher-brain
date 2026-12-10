// THE MEASUREMENT — bb_ask hit rate on bettercap, both ceilings, every config, through the REAL handler.
//
// WHAT THIS ANSWERS. The ledger's ASK-013/ASK-016 numbers were all measured on SampleApp,
// which is unreadable in this sandbox (SYS-018). This harness re-measures the SAME
// question on the corpus that IS readable — bettercap — so the campaign has a second,
// independent, reproducible data point instead of one single-copy corpus it can never
// re-check.
//
// WHY THE REAL HANDLER. Re-measuring through a reimplementation is this campaign's most
// repeated error (RESEARCH-FINAL §4). Every answer here comes from
// `node bin/bb tool bb_ask` — the compiled entry — never from an in-process reimplementation
// and never from `npx tsx`, which inflates timings 1.4-2.6 s.
//
// WHY BOTH CEILINGS. ASK-002: the default 2 s wait ceiling is SHORTER than the embedding
// provider, so the route is nondeterministic call to call. A hit rate measured only at the
// default is a hit rate of the KEYWORD route, mislabelled. So every configuration is run
// twice: at the shipped default ceiling (2000 ms) and at 45 s, which is past the provider's
// measured latency.
//
// WHY CORPUS COUNTS BEFORE *AND* AFTER. A number is only comparable to another number if
// the index did not move under it. The store here is a read-only COPY, so it cannot move —
// which is exactly why the before/after pair is recorded anyway: it is the proof.
//
// COLUMNS, and the honest denominator. `null` means the expected file was not returned in
// the page at all. top-1 and top-3 are counted against the ANSWER KEY's expected file.
// The vector-route and keyword-route rows are counted separately, because a combined
// figure hides which route is responsible — the mistake ASK-013 made for a whole session.
//
// Run:
//   export BB_DATA_DIR=<repo>/.bbdata-readonly BB_NO_AUTO_REFRESH=1
//   npx tsx validation/tools/bb_ask/work/measure-bettercap.mts --label baseline
//   ... --label fix --env BB_ASK_SCAN_ORDER=hash,BB_ASK_SCAN_CODE_ONLY=1
import { spawnSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { KEY, verifyKey, CORPUS_ROOT, MODEL } from "./ask-key-bettercap.mts"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, "..", "..", "..", "..")
const LIMIT = 3
const label = argOf("--label") ?? "unlabelled"

function argOf(flag: string): string | undefined {
  const i = process.argv.indexOf(flag)
  return i >= 0 ? process.argv[i + 1] : undefined
}
/** `--env A=1,B=2` becomes an extra environment for every child call. */
function envOverrides(): Record<string, string> {
  const raw = argOf("--env")
  const out: Record<string, string> = {}
  if (!raw) return out
  for (const pair of raw.split(",")) {
    const eq = pair.indexOf("=")
    if (eq > 0) out[pair.slice(0, eq)] = pair.slice(eq + 1)
  }
  return out
}
const OVERRIDES = envOverrides()

/** The two ceilings: the shipped default, and one past the provider's measured latency. */
const CEILINGS = [
  { id: "default", ms: 2000, label: "shipped default 2000 ms" },
  { id: "armed", ms: 45000, label: "45 s (past provider latency)" },
] as const

type Row = {
  q: string
  expect: string
  rank: number | null
  top1: boolean
  top3: boolean
  method: string
  reason: string | null
  pool: string | null
  scanOrder: string | null
  scanned: string | null
  scored: string | null
  ms: number
  got: string[]
  error?: string
}

const SQL = (): string =>
  execSqlite(`SELECT (SELECT COUNT(*) FROM brain_symbol), (SELECT COUNT(*) FROM brain_file),` +
    ` (SELECT COUNT(*) FROM brain_semantic_embedding),` +
    ` (SELECT COUNT(*) FROM brain_semantic_embedding WHERE embedding_model='${MODEL}'),` +
    ` (SELECT COUNT(*) FROM brain_semantic_embedding e JOIN brain_symbol s ON s.id=e.entity_id JOIN brain_file f ON f.id=s.file_id` +
    `   WHERE e.embedding_model='${MODEL}' AND e.vector_dimension=4096 AND f.language IN` +
    `   ('dart','typescript','tsx','javascript','jsx','python','go','java','kotlin','rust','ruby','swift','c','cpp','cs','csharp','php','scala','elixir','clojure','haskell','lua','r','julia','zig'));`)

function execSqlite(q: string): string {
  const db = path.join(process.env.BB_DATA_DIR ?? path.join(REPO, ".bbdata-readonly"), "projects", "4c7590f1cba319aac298a50453c0ec440f2dc857", "brain.db")
  const r = spawnSync("sqlite3", [`file:${db}?mode=ro`, "-separator", "\u001f", q], { encoding: "utf8" })
  if (r.status !== 0) return ""
  return r.stdout.trim()
}

function corpus(): { symbols: number; files: number; embeddings: number; modelRows: number; codePoolRows: number } {
  const [s, f, e, m, c] = SQL().split("\u001f").map(Number)
  return { symbols: s, files: f, embeddings: e, modelRows: m, codePoolRows: c }
}

/** One real bb_ask call. Returns the raw answer text and the wall time. */
function ask(q: string, ceilingMs: number): { text: string; ms: number; code: number | null } {
  const env = { ...process.env, ...OVERRIDES, BB_EMBEDDING_TIMEOUT_MS: String(ceilingMs) }
  const started = Date.now()
  const r = spawnSync("node", ["bin/bb", "tool", "bb_ask", "--dir", CORPUS_ROOT, "--args", JSON.stringify({ query: q, limit: LIMIT })], {
    cwd: REPO,
    env,
    encoding: "utf8",
    timeout: 240_000,
  })
  const ms = Date.now() - started
  return { text: `${r.stdout ?? ""}\n${r.stderr ?? ""}`, ms, code: r.status }
}

/** The files an answer points at, in delivered order, de-duplicated by file. */
function gotFiles(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/^--- File: (.+?) \(Line /gm)) {
    const p = m[1].trim()
    if (!out.includes(p)) out.push(p)
  }
  return out
}

/** The `[retrieval: …]` declaration line, parsed into the fields this report quotes. */
function retrieval(text: string): Record<string, string | null> {
  const line = text.split("\n").find((l) => l.trim().startsWith("[retrieval:")) ?? ""
  const get = (k: string): string | null => {
    const m = line.match(new RegExp(`(?:^|[,\\s])${k}=([^,)]*)`))
    return m ? m[1].trim() : null
  }
  return {
    method: get("method"),
    reason: get("reason"),
    pool: get("pool"),
    scanned: get("scanned"),
    scored: get("scored"),
  }
}

async function runConfig(): Promise<void> {
  verifyKey() // aborts on an invalid key — never measure against a guessed expectation
  const before = corpus()
  const configs: Array<{ ceiling: (typeof CEILINGS)[number]; rows: Row[] }> = []

  for (const ceiling of CEILINGS) {
    const rows: Row[] = []
    for (const entry of KEY) {
      const { text, ms, code } = ask(entry.q, ceiling.ms)
      const got = gotFiles(text)
      const rank = got.indexOf(entry.expect)
      const r = retrieval(text)
      rows.push({
        q: entry.q,
        expect: entry.expect,
        rank: rank < 0 ? null : rank + 1,
        top1: rank === 0,
        top3: rank >= 0 && rank < 3,
        method: r.method ?? "UNKNOWN",
        reason: r.reason,
        pool: r.pool,
        scanOrder: OVERRIDES.BB_ASK_SCAN_ORDER ?? "hash",
        scanned: r.scanned,
        scored: r.scored,
        ms,
        got,
        ...(code !== 0 && code !== null ? { error: `exit ${code}` } : {}),
      })
      const mark = rank === 0 ? "TOP1" : rank > 0 && rank < 3 ? `top${rank + 1}` : "MISS"
      console.log(`  [${ceiling.id}] ${mark.padEnd(5)} rank=${String(rank < 0 ? "null" : rank + 1).padEnd(4)} ${entry.q.slice(0, 66)}`)
    }
    configs.push({ ceiling, rows })
  }

  const after = corpus()
  const summary = (rows: Row[]) => {
    const vectorRows = rows.filter((r) => r.method === "vector")
    const kwRows = rows.filter((r) => r.method === "keyword-fallback")
    const failed = rows.filter((r) => r.error)
    return {
      questions: rows.length,
      top1: rows.filter((r) => r.top1).length,
      top3: rows.filter((r) => r.top3).length,
      top3Pct: round1((100 * rows.filter((r) => r.top3).length) / rows.length),
      top1Pct: round1((100 * rows.filter((r) => r.top1).length) / rows.length),
      vector: { n: vectorRows.length, top1: vectorRows.filter((r) => r.top1).length, top3: vectorRows.filter((r) => r.top3).length },
      keyword: { n: kwRows.length, top1: kwRows.filter((r) => r.top1).length, top3: kwRows.filter((r) => r.top3).length },
      failedRows: failed.length,
      medianMs: median(rows.map((r) => r.ms)),
      maxMs: Math.max(...rows.map((r) => r.ms)),
      slotComposition: compose(rows),
    }
  }

  const payload = {
    label,
    at: new Date().toISOString(),
    corpusRoot: CORPUS_ROOT,
    model: MODEL,
    limit: LIMIT,
    overrides: OVERRIDES,
    scanCapBinding: {
      /** The cap actually in force for this run. */
      cap: Number(OVERRIDES.BB_VECTOR_SCAN_CAP ?? 20_000),
      /** Total rows in the compared model space — the cap binds only when cap < this. */
      modelSpaceRows: before.modelRows,
      codePoolRows: before.codePoolRows,
      binds: Number(OVERRIDES.BB_VECTOR_SCAN_CAP ?? 20_000) < before.modelRows,
    },
    answerKey: { size: KEY.length, derivedFrom: "the index (brain_symbol JOIN brain_file), verified single-copy + embedded at load" },
    corpusBefore: before,
    corpusAfter: after,
    corpusStable: before.symbols === after.symbols && before.embeddings === after.embeddings,
    configs: configs.map((c) => ({ ceiling: c.ceiling, summary: summary(c.rows), rows: c.rows })),
  }

  const out = path.join(HERE, `MEASURE-${label}.json`)
  writeFileSync(out, JSON.stringify(payload, null, 2))

  console.log(`\n=== ${label} ===`)
  console.log(`corpus: ${before.symbols} symbols / ${before.files} files / ${before.embeddings} embeddings / ${before.modelRows} in ${MODEL}`)
  console.log(`stable under the run: ${payload.corpusStable}\n`)
  console.log("| config | ceiling | top-1 | top-3 | vector route | keyword route | median ms |")
  console.log("|---|---|---|---|---|---|---|")
  for (const c of configs) {
    const sm = summary(c.rows)
    console.log(`| ${label} | ${c.ceiling.id} (${c.ceiling.ms} ms) | ${sm.top1}/${sm.questions} (${sm.top1Pct}%) | **${sm.top3}/${sm.questions} (${sm.top3Pct}%)** | ${sm.vector.top3}/${sm.vector.n} | ${sm.keyword.top3}/${sm.keyword.n} | ${sm.medianMs} |`)
  }
  console.log(`\nwrote ${path.relative(REPO, out)}`)
}

function compose(rows: Row[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of rows) for (const f of r.got) {
    const ext = f.includes(".") ? f.slice(f.lastIndexOf(".") + 1) : "(none)"
    const dir = f.includes("/") ? f.slice(0, f.indexOf("/")) : "(root)"
    out[`ext:${ext}`] = (out[`ext:${ext}`] ?? 0) + 1
    out[`dir:${dir}`] = (out[`dir:${dir}`] ?? 0) + 1
  }
  return out
}
const round1 = (n: number) => Math.round(n * 10) / 10
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : Math.round((s[s.length / 2 - 1] + s[s.length / 2]) / 2)
}

await runConfig()
