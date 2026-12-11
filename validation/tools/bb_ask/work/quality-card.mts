// THE 19-QUESTION CARD — reproducibility harness with INDEX-DERIVED ground truth.
//
// WHY THIS FILE EXISTS AND WHAT IT REPLACES. The campaign's headline number for
// bb_ask was, until now, scored against a list of expected file paths typed into
// a probe by hand. That is how three earlier findings were wrong: a hand-written
// expected file is an ASSERTION about the repository, and when the repository
// moves (SampleApp is live — SYS-014) the assertion silently becomes false while
// the score keeps printing. This harness derives every expected file FROM THE
// INDEX at run time, so the ground truth cannot rot independently of the corpus
// it is scored against.
//
// HOW THE DERIVATION WORKS — and why it is not circular.
//   For each question the harness names ONE behaviour anchor: a symbol that must
//   exist for the behaviour to exist (`StripeService` for "where is payment
//   verified"). That anchor is a choice of SUBJECT, not of ANSWER. The harness then
//   asks the INDEX where that symbol is DECLARED, under a rule strict enough that it
//   must produce exactly one file:
//       symbol_type = 'class' AND language = 'dart' AND path LIKE 'lib/%'
//   A class name is unique within the application source; if the rule matches zero
//   files the corpus rotted (exit 3, "rotted corpus"), and if it matches more than
//   one the anchor is ambiguous and is REFUSED rather than guessed. Neither an
//   expected path nor an accept-set is written by hand anywhere in this file — the
//   only hand-written things are the QUESTION TEXT and the SYMBOL NAME, and a
//   symbol name is not an answer.
//
// WHAT IS STILL A JUDGEMENT, DECLARED. "Which symbol is the subject of this
// question" is a human reading of the question. `lib/services/pms/stripe_service.dart`
// is NOT typed anywhere in this file; `StripeService` is. A reader who disagrees
// about the subject can change one word and re-run — which is the property a
// hand-typed expected path never had.
//
// THE MEASUREMENT ITSELF goes through the REAL handler
// (`npx tsx src/cli/index.ts tool bb_ask`), never a reimplementation: this
// campaign's most repeated error is a probe that disagrees with the product.
//
// DENOMINATOR. 19 — every question is scored, including rows the tool answers with
// a non-vector route or with a no-answer flake (recorded as FAILED and reported,
// never dropped, because a dropped row inflates the rate).
//
// Run:
//   source validation/tools/bb_ask/work/ask-env.sh
//   npx tsx validation/tools/bb_ask/work/quality-card.mts
//   # optionally: CARD_ONLY=vector,keyword  or  CARD_ENV_OVERRIDE="BB_ASK_SCAN_CODE_ONLY=0"
import { spawnSync } from "node:child_process"
import { existsSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, "..", "..", "..", "..")
const TARGET = process.env.SAMPLEAPP ?? "<corpus-root>/SampleApp"
const PROJECT_ID = process.env.SAMPLEAPP_ID
if (!PROJECT_ID) {
  console.error("SAMPLEAPP_ID is not set — source validation/tools/bb_ask/work/ask-env.sh first.")
  process.exit(2)
}
const DB = `${process.env.HOME}/.bb/projects/${PROJECT_ID}/brain.db`
const LIMIT = 3

/**
 * THE EMBEDDING WAIT CEILING, PINNED — and why the card is measured with it.
 *
 * ASK-002 measured the shipped 2,000 ms ceiling as SHORTER than the provider
 * (5.2–6.0 s on the reference store), so five identical calls produced two
 * different routes: `keyword-fallback/embedding-timeout` and, when the provider
 * happened to win the race, a real vector answer. A hit rate computed under that
 * ceiling is a rate over a COIN FLIP, not over the tool: two runs of the same card
 * disagree because the provider's latency varied, and ASK-016 had to DISCARD two
 * runs (8/19 and 7/19 empty answers) for exactly this reason.
 *
 * So the card pins the ceiling well above the measured provider latency, making
 * the route a function of the CORPUS rather than of jitter. This is a measurement
 * setting, not a product change — the product's ceiling is untouched — and it is
 * declared on every result so no reader mistakes the card for a claim about the
 * shipped ceiling. `CEILING_DECLARED` is what makes the number reproducible.
 */
const CEILING_DECLARED = process.env.CARD_EMBEDDING_CEILING_MS ?? "30000"
const pinEnv = { BB_EMBEDDING_TIMEOUT_MS: CEILING_DECLARED }

/** One row = the question as a user would ask it, plus the SYMBOL whose behaviour is being asked about. */
type Question = { q: string; anchor: string }

const QUESTIONS: Question[] = [
  { q: "where is payment verified", anchor: "StripeService" },
  { q: "how is wallet balance recomputed", anchor: "WalletRepositoryImpl" },
  { q: "where are review photos uploaded", anchor: "UploadService" },
  { q: "how does the auth interceptor work", anchor: "ApiClient" },
  { q: "how is the business discovery map ranked", anchor: "BusinessDeduplicator" },
  { q: "how is the order number generated", anchor: "OrderService" },
  { q: "where is the firebase token refreshed", anchor: "AuthRepository" },
  { q: "how are push notifications handled in the foreground", anchor: "FCMNotificationService" },
  { q: "where is the subscription billing history loaded", anchor: "BillingHistoryList" },
  { q: "how is the search radius configured", anchor: "EnvironmentConfig" },
  { q: "where are location queries written", anchor: "LocationQueries" },
  { q: "how does the translation service work", anchor: "TranslationServiceImpl" },
  { q: "where is the theme defined", anchor: "IdentityColors" },
  { q: "how is analytics tracked", anchor: "UserAnalytics" },
  { q: "where is the geofence calculated", anchor: "GeofenceCalculationService" },
  { q: "how does the icebreaker chat repository work", anchor: "IcebreakerRepository" },
  { q: "where is the refund repository implemented", anchor: "RefundRepositoryImpl" },
  { q: "how is the business registration service structured", anchor: "BusinessRegistrationService" },
  { q: "where is the deep link handler", anchor: "DeepLinkHandler" },
]

// The non-code control: a question whose right answer is deliberately NOT
// application source. It exists to keep the code-pool default honest — a code
// pool that can only ever return code would answer this question wrongly forever,
// so the harness records what happens to it rather than pretending it is not asked.
const NON_CODE_CONTROL = { q: "where is the database schema defined", expectLangs: ["sql", "yaml", "json", "markdown"] }

const norm = (p: string) => p.replace(/^\.\//, "").replace(/\\/g, "/")

function sql(query: string): string {
  const r = spawnSync("sqlite3", [`file:${DB}?mode=ro`, query], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`sqlite failed: ${r.stderr}`)
  return (r.stdout ?? "").trim()
}

/**
 * DERIVE the expected file from the index. Never hand-written.
 *
 * The rule is deliberately stricter than "a symbol with this name exists": it
 * demands a CLASS declared in application source, because that is the shape that
 * is unique per behaviour. `StripeService` also appears as a CONSTANT in JS test
 * files — accepting by name alone would score an answer pointing at a test fixture
 * as a hit, and a test name is not where Stripe payments are verified.
 *
 * Returns the ONE file, or throws with the reason it could not (0 = rotted corpus,
 * >1 = ambiguous anchor that must be fixed in this file rather than guessed).
 */
function deriveExpected(anchor: string): string {
  const paths = sql(
    `SELECT f.relative_path FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id ` +
      `WHERE s.project_id = '${PROJECT_ID}' AND s.name = '${anchor}' ` +
      `AND s.symbol_type = 'class' AND f.language = 'dart' AND f.relative_path LIKE 'lib/%' ` +
      `GROUP BY f.relative_path ORDER BY f.relative_path;`,
  )
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
  if (paths.length === 0) {
    throw new Error(
      `ROTTED CORPUS: anchor '${anchor}' is not a class in any lib/*.dart file of this index — ` +
        `the expected answer cannot be derived, so this question cannot be scored.`,
    )
  }
  if (paths.length > 1) {
    throw new Error(`AMBIGUOUS ANCHOR: '${anchor}' is declared in ${paths.length} files (${paths.join(", ")}); fix the anchor in this harness rather than guessing.`)
  }
  return paths[0]
}

function rankedFiles(stdout: string): string[] {
  const out: string[] = []
  for (const line of stdout.split("\n")) {
    const m = /^--- File: (.+?) \(Line \d+\) ---$/.exec(line.trim())
    if (!m) continue
    const p = norm(m[1].trim())
    if (!out.includes(p)) out.push(p)
  }
  return out
}

function askOnce(question: string) {
  const t0 = Date.now()
  const r = spawnSync(
    "npx",
    ["tsx", path.join(REPO, "src/cli/index.ts"), "tool", "bb_ask", "--dir", TARGET, "--args", JSON.stringify({ query: question, limit: LIMIT })],
    { encoding: "utf8", env: { ...process.env, BB_NO_AUTO_REFRESH: "1", ...pinEnv }, timeout: 600_000, maxBuffer: 32 * 1024 * 1024 },
  )
  const raw = `${r.stdout ?? ""}${r.stderr ?? ""}`
  const method = /method=([a-z-]+)/.exec(raw)?.[1]
  const reason = /(?:^|[,\s])reason=([a-z-]+)/.exec(raw)?.[1] ?? null
  const scanned = /scanned=(\d+)(?:\/(\d+))?/.exec(raw)
  const pool = /pool=([a-z]+)/.exec(raw)?.[1]
  const poolFallback = /poolFallback=/.test(raw)
  return {
    files: rankedFiles(raw),
    method: method ?? "?",
    reason,
    ms: Date.now() - t0,
    scanned: scanned ? Number(scanned[1]) : null,
    scannedPool: scanned && scanned[2] ? Number(scanned[2]) : null,
    pool: pool ?? null,
    poolFallback,
    raw,
  }
}

const CODE_RE = /\.(dart|ts|tsx|js|mjs|py|go|java|kt|rs|rb|swift|c|cpp|cs)$/

function corpus() {
  const c = (q: string) => Number(sql(q)) || 0
  return {
    symbols: c("SELECT COUNT(*) FROM brain_symbol"),
    files: c("SELECT COUNT(*) FROM brain_file"),
    embeddings: c("SELECT COUNT(*) FROM brain_semantic_embedding"),
    codeVectors: c(
      "SELECT COUNT(*) FROM brain_semantic_embedding e JOIN brain_symbol s ON s.id=e.entity_id JOIN brain_file f ON f.id=s.file_id " +
        "WHERE f.language IN ('dart','typescript','tsx','javascript','jsx','python','go','java','kotlin','rust','ruby','swift','c','cpp','cs','csharp','php','scala','elixir','clojure','haskell','lua','r','julia','zig')",
    ),
  }
}

// ── ground truth first: a rotted corpus must fail BEFORE any call is made ────
let groundTruth: Array<{ q: string; anchor: string; expect: string }>
try {
  groundTruth = QUESTIONS.map((item) => ({ ...item, expect: deriveExpected(item.anchor) }))
} catch (error: any) {
  console.error(`CARD ABORTED (exit 3) — ${error.message}`)
  process.exit(3)
}

const corpusBefore = corpus()
const rows: any[] = []
const startedAt = new Date().toISOString()

for (const item of groundTruth) {
  // A row with no `method=` produced NO ANSWER (provider/read flake) — a different
  // fact from "the tool answered and ranked it wrong". Retried twice, then recorded
  // as FAILED and counted in the denominator, never dropped.
  let ask = askOnce(item.q)
  for (let attempt = 0; attempt < 2 && ask.method === "?"; attempt++) {
    process.stderr.write(`RETRY ${attempt + 1} ${item.q}\n`)
    ask = askOnce(item.q)
  }
  const rank = ask.files.findIndex((f) => f === item.expect || f.endsWith("/" + item.expect)) + 1 || null
  rows.push({
    q: item.q,
    anchor: item.anchor,
    expect: item.expect,
    rank,
    top1: rank === 1,
    top3: rank !== null && rank <= LIMIT,
    method: ask.method === "?" ? "FAILED" : ask.method,
    reason: ask.reason,
    pool: ask.pool,
    poolFallback: ask.poolFallback,
    scanned: ask.scanned,
    scannedPool: ask.scannedPool,
    ms: ask.ms,
    got: ask.files.slice(0, LIMIT),
    ...(ask.method === "?" ? { rawTail: ask.raw.slice(-700) } : {}),
  })
  process.stderr.write(`${rows.length}/19 rank=${rank ?? "-"} ${ask.method} pool=${ask.pool} ${ask.ms}ms ${item.q}\n`)
}

// The non-code control runs on the SAME code path, so the trade is measured and
// not asserted. It is reported separately and is NOT part of the 19-question rate.
const ctlAsk = askOnce(NON_CODE_CONTROL.q)
const control = {
  q: NON_CODE_CONTROL.q,
  expectLangs: NON_CODE_CONTROL.expectLangs,
  method: ctlAsk.method === "?" ? "FAILED" : ctlAsk.method,
  pool: ctlAsk.pool,
  poolFallback: ctlAsk.poolFallback,
  got: ctlAsk.files.slice(0, LIMIT),
  answeredWithAcceptedLanguage: ctlAsk.files.some((f) => NON_CODE_CONTROL.expectLangs.some((l) => f.endsWith("." + (l === "markdown" ? "md" : l)))),
  ms: ctlAsk.ms,
}

const corpusAfter = corpus()
const n = rows.length
const t1 = rows.filter((r) => r.top1).length
const t3 = rows.filter((r) => r.top3).length
const vec = rows.filter((r) => r.method === "vector")
const kw = rows.filter((r) => r.method !== "vector" && r.method !== "FAILED")
const failed = rows.filter((r) => r.method === "FAILED").length
const slots = rows.flatMap((r) => r.got)
const sortedMs = rows.map((r) => r.ms).sort((a, b) => a - b)
const pct = (a: number, b: number) => (b === 0 ? null : Math.round((a / b) * 1000) / 10)

const summary = {
  limit: LIMIT,
  startedAt,
  target: TARGET,
  groundTruth: {
    derivedFrom: "brain_symbol (symbol_type='class' AND language='dart' AND relative_path LIKE 'lib/%'), one anchor per question",
    handWrittenExpectedPaths: 0,
    anchors: groundTruth.length,
  },
  embeddingCeilingMs: Number(CEILING_DECLARED),
  corpusBefore,
  corpusAfter,
  corpusStable: JSON.stringify(corpusBefore) === JSON.stringify(corpusAfter),
  denominator: n,
  top1: t1,
  top1Pct: pct(t1, n),
  top3: t3,
  top3Pct: pct(t3, n),
  failedRows: failed,
  vector: {
    questions: vec.length,
    top1: vec.filter((r) => r.top1).length,
    top3: vec.filter((r) => r.top3).length,
    top3Pct: pct(vec.filter((r) => r.top3).length, vec.length),
  },
  keyword: {
    questions: kw.length,
    top1: kw.filter((r) => r.top1).length,
    top3: kw.filter((r) => r.top3).length,
    top3Pct: pct(kw.filter((r) => r.top3).length, kw.length),
  },
  latency: {
    medianMs: sortedMs[Math.floor(sortedMs.length / 2)],
    minMs: sortedMs[0],
    maxMs: sortedMs[sortedMs.length - 1],
    vectorMedianMs: (() => { const v = vec.map((r) => r.ms).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null })(),
  },
  slots: {
    total: slots.length,
    code: slots.filter((f) => CODE_RE.test(f)).length,
    nonCode: slots.filter((f) => !CODE_RE.test(f)).length,
    libSlots: slots.filter((f) => f.startsWith("lib/")).length,
    dartSlots: slots.filter((f) => f.endsWith(".dart")).length,
    poolFallbackAnswers: rows.filter((r) => r.poolFallback).length,
  },
  nonCodeControl: control,
  rows,
}

const OUT = path.join(HERE, "CARD-LATEST.json")
writeFileSync(OUT, JSON.stringify(summary, null, 2))

console.log(
  JSON.stringify(
    {
      denominator: n,
      top1: `${t1}/${n} = ${summary.top1Pct}%`,
      top3: `${t3}/${n} = ${summary.top3Pct}%`,
      vectorRoute: `${summary.vector.top3}/${vec.length} = ${summary.vector.top3Pct}%`,
      keywordRoute: `${summary.keyword.top3}/${kw.length} = ${summary.keyword.top3Pct}%`,
      failedRows: failed,
      corpusStable: summary.corpusStable,
      medianMs: summary.latency.medianMs,
      slots: summary.slots,
      nonCodeControl: control,
      out: OUT,
    },
    null,
    2,
  ),
)
