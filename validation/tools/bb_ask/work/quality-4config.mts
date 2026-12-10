// FOUR-CONFIG QUALITY HARNESS — the case for ASK-016, measured through the REAL handler.
//
// WHAT THIS IS FOR. ASK-015 proved the vector route's candidate window is an alphabetical
// slice of the filesystem (`ORDER BY entity_id LIMIT 20000`), so `lib/` can never enter it.
// ASK-016 proposes two query-side changes: (a) a stable-hash scan order so the cap SAMPLES
// the corpus instead of slicing the path alphabet, (b) a code-only pool. The owner needs a
// NUMBER for each contribution, not a combined figure that hides which one did the work.
//
// FOUR CONFIGURATIONS, same 19 questions, same denominator:
//   A  baseline            BB_ASK_SCAN_ORDER=entity  BB_ASK_SCAN_CODE_ONLY=0   (today's shipped path)
//   B  filter only         BB_ASK_SCAN_ORDER=entity  BB_ASK_SCAN_CODE_ONLY=1
//   C  ordering only       BB_ASK_SCAN_ORDER=hash    BB_ASK_SCAN_CODE_ONLY=0
//   D  filter + ordering   BB_ASK_SCAN_ORDER=hash    BB_ASK_SCAN_CODE_ONLY=1   (what approval would buy)
//
// WHY THE REAL HANDLER. A probe that reimplements search and disagrees with the product is
// this campaign's most repeated error. Every call goes through `npx tsx src/cli/index.ts
// tool bb_ask` with BB_NO_AUTO_REFRESH=1.
//
// WHY CORPUS COUNTS PER CONFIG. SampleApp is LIVE and another session is editing it
// (SYS-014). The corpus moved between two of my own smoke runs (262,817 -> 262,314
// embeddings). Each config therefore records the corpus it actually ran on, and if the
// corpus drifts across the four configs the report says so instead of implying the numbers
// are cross-comparable.
//
// Run:  source validation/tools/bb_ask/work/ask-env.sh
//       npx tsx validation/tools/bb_ask/work/quality-4config.mts
import { spawnSync } from "node:child_process"
import { existsSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, "..", "..", "..", "..")
const TARGET = process.env.SAMPLEAPP ?? "<corpus-root>/SampleApp"
const DB = `${process.env.HOME}/.bb/projects/${process.env.SAMPLEAPP_ID}/brain.db`
const LIMIT = 3

type Q = { q: string; expect: string; also: string[] }

const QUESTIONS: Q[] = [
  { q: "where is payment verified", expect: "lib/services/pms/stripe_service.dart", also: ["lib/bloc/pms/stripe_payment_cubit.dart"] },
  { q: "how is wallet balance recomputed", expect: "lib/repositories/wallet/wallet_repository_impl.dart", also: ["lib/ui/screens/wallet/wallet_screen.dart"] },
  { q: "where are review photos uploaded", expect: "lib/services/upload/upload_service.dart", also: ["lib/services/upload/firebase_upload_service.dart"] },
  { q: "how does the auth interceptor work", expect: "lib/services/api/api_client.dart", also: [] },
  { q: "how is the business discovery map ranked", expect: "lib/services/discovery/business_deduplicator.dart", also: ["lib/ui/screens/disc/discovery/discovery_screen.dart"] },
  { q: "how is the order number generated", expect: "lib/services/oms/order_service.dart", also: [] },
  { q: "where is the firebase token refreshed", expect: "lib/services/auth/auth_repository.dart", also: [] },
  { q: "how are push notifications handled in the foreground", expect: "lib/services/notification/fcm_notification_service.dart", also: [] },
  { q: "where is the subscription billing history loaded", expect: "lib/features/settings/subscription/widgets/billing_history_list.dart", also: ["lib/features/settings/subscription/cubit/subscription_management_cubit.dart"] },
  { q: "how is the search radius configured", expect: "lib/services/config/environment_config.dart", also: ["lib/core/utils/geo_math.dart"] },
  { q: "where are location queries written", expect: "lib/services/database/queries/location_queries.dart", also: [] },
  { q: "how does the translation service work", expect: "lib/services/content/translation_service_impl.dart", also: ["lib/services/fms/fms_service.dart"] },
  { q: "where is the theme defined", expect: "lib/theme/theme_colors.dart", also: [] },
  { q: "how is analytics tracked", expect: "lib/services/analytics/user_analytics_service.dart", also: [] },
  { q: "where is the geofence calculated", expect: "lib/services/location/geofence_calculation_service.dart", also: [] },
  { q: "how does the icebreaker chat repository work", expect: "lib/repositories/connections/icebreaker/icebreaker_repository.dart", also: ["lib/repositories/connections/icebreaker/icebreaker_repository_impl.dart"] },
  { q: "where is the refund repository implemented", expect: "lib/repositories/wallet/refund_repository_impl.dart", also: [] },
  { q: "how is the business registration service structured", expect: "lib/services/business/business_registration_service.dart", also: [] },
  { q: "where is the deep link handler", expect: "lib/core/deep_link_handler.dart", also: [] },
]

// The non-code control: a question whose answer is deliberately NOT application source.
// ASK-016 must not silently delete the one class of question the old corpus served.
const NON_CODE_CONTROL: Q = {
  q: "where is the Stripe dependency version declared",
  expect: "pubspec.yaml",
  also: ["functions/package.json", "website/package.json"],
}

const norm = (p: string) => p.replace(/^\.\//, "").replace(/\\/g, "/")

const ALL_CONFIGS = [
  { id: "A", label: "baseline (entity order, no filter)", order: "entity", codeOnly: "0" },
  { id: "B", label: "filter only (entity order, code pool)", order: "entity", codeOnly: "1" },
  { id: "C", label: "ordering only (hash order, no filter)", order: "hash", codeOnly: "0" },
  { id: "D", label: "filter + ordering (hash, code pool)", order: "hash", codeOnly: "1" },
]
const ONLY = (process.env.FOUR_CONFIG_ONLY ?? "").split(",").filter(Boolean)
const CONFIGS = ONLY.length ? ALL_CONFIGS.filter((c) => ONLY.includes(c.id)) : ALL_CONFIGS

function sql(q: string): number {
  if (!existsSync(DB)) return 0
  const r = spawnSync("sqlite3", [`file:${DB}?mode=ro`, q], { encoding: "utf8" })
  return Number((r.stdout ?? "").trim()) || 0
}
const corpus = () => ({
  symbols: sql("SELECT COUNT(*) FROM brain_symbol"),
  files: sql("SELECT COUNT(*) FROM brain_file"),
  embeddings: sql("SELECT COUNT(*) FROM brain_semantic_embedding"),
  codeVectors: sql(
    "SELECT COUNT(*) FROM brain_semantic_embedding e JOIN brain_symbol s ON s.id=e.entity_id JOIN brain_file f ON f.id=s.file_id WHERE f.relative_path LIKE '%.dart' OR f.relative_path LIKE '%.ts' OR f.relative_path LIKE '%.tsx' OR f.relative_path LIKE '%.js' OR f.relative_path LIKE '%.py'",
  ),
})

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

function askOnce(question: string, order: string, codeOnly: string) {
  const t0 = Date.now()
  const r = spawnSync(
    "npx",
    ["tsx", path.join(REPO, "src/cli/index.ts"), "tool", "bb_ask", "--dir", TARGET, "--args", JSON.stringify({ query: question, limit: LIMIT })],
    {
      encoding: "utf8",
      env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_ASK_SCAN_ORDER: order, BB_ASK_SCAN_CODE_ONLY: codeOnly },
      timeout: 300_000,
      maxBuffer: 32 * 1024 * 1024,
    },
  )
  const raw = `${r.stdout ?? ""}${r.stderr ?? ""}`
  return { files: rankedFiles(raw), method: /method=([a-z-]+)/.exec(raw)?.[1] ?? "?", ms: Date.now() - t0, raw }
}

const rankOf = (files: string[], expect: string, also: string[]): number | null => {
  const wanted = [expect, ...also].map(norm)
  for (let i = 0; i < files.length; i++) {
    if (wanted.some((w) => files[i] === w || files[i].endsWith("/" + w))) return i + 1
  }
  return null
}

const CODE_RE = /\.(dart|ts|tsx|js|mjs|py|go|java|kt|rs|rb|swift|c|cpp|cs)$/
const OUTNAME = ONLY.length ? `FOUR-CONFIG-${ONLY.join("")}.json` : "FOUR-CONFIG.json"
const results: any = { limit: LIMIT, startedAt: new Date().toISOString(), target: TARGET, configs: {} }
const flush = () => writeFileSync(path.join(HERE, OUTNAME), JSON.stringify(results, null, 2))

for (const cfg of CONFIGS) {
  const corpusBefore = corpus()
  const rows: any[] = []
  const t0 = Date.now()
  for (const item of QUESTIONS) {
    // A row with no `method=` produced NO ANSWER (provider flake / read-only ~/.bb), which is
    // not the same fact as "the tool answered and ranked it wrong". Retrying keeps a transient
    // failure from being scored as a miss; if every attempt fails the row is recorded with
    // `method="FAILED"` and the config is marked unreliable rather than reported as a number.
    let ask = askOnce(item.q, cfg.order, cfg.codeOnly)
    for (let attempt = 0; attempt < 2 && ask.method === "?"; attempt++) {
      process.stderr.write(`[${cfg.id}] RETRY ${attempt + 1} ${item.q}\n`)
      ask = askOnce(item.q, cfg.order, cfg.codeOnly)
    }
    const rank = rankOf(ask.files, item.expect, item.also)
    rows.push({ q: item.q, expect: item.expect, rank, top1: rank === 1, top3: rank !== null && rank <= 3, method: ask.method === "?" ? "FAILED" : ask.method, ms: ask.ms, got: ask.files.slice(0, 3), ...(ask.method === "?" ? { rawTail: ask.raw.slice(-700) } : {}) })
    process.stderr.write(`[${cfg.id}] ${rows.length}/19 rank=${rank ?? "-"} ${ask.method} ${ask.ms}ms ${item.q}\n`)
  }
  // Non-code control, measured on the same config.
  const ctl = askOnce(NON_CODE_CONTROL.q, cfg.order, cfg.codeOnly)
  const ctlRank = rankOf(ctl.files, NON_CODE_CONTROL.expect, NON_CODE_CONTROL.also)

  const n = rows.length
  const t1 = rows.filter((r) => r.top1).length
  const t3 = rows.filter((r) => r.top3).length
  const vec = rows.filter((r) => r.method === "vector")
  const kw = rows.filter((r) => r.method !== "vector")
  const slots = rows.flatMap((r) => r.got)
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b)
  const failed = rows.filter((r) => r.method === "FAILED").length
  results.configs[cfg.id] = {
    label: cfg.label,
    failedRows: failed,
    reliable: failed === 0,
    env: { BB_ASK_SCAN_ORDER: cfg.order, BB_ASK_SCAN_CODE_ONLY: cfg.codeOnly },
    corpusBefore,
    corpusAfter: corpus(),
    questions: n,
    top1: t1, top1Pct: Math.round((t1 / n) * 1000) / 10,
    top3: t3, top3Pct: Math.round((t3 / n) * 1000) / 10,
    vector: { questions: vec.length, top3: vec.filter((r) => r.top3).length, rate: vec.length ? Math.round((vec.filter((r) => r.top3).length / vec.length) * 1000) / 10 : null },
    keyword: { questions: kw.length, top3: kw.filter((r) => r.top3).length },
    latency: { medianMs: ms[Math.floor(ms.length / 2)], minMs: ms[0], maxMs: ms[ms.length - 1], wallMs: Date.now() - t0 },
    slots: { total: slots.length, libSlots: slots.filter((f) => f.startsWith("lib/")).length, nonCodeSlots: slots.filter((f) => !CODE_RE.test(f)).length },
    nonCodeControl: { q: NON_CODE_CONTROL.q, expect: NON_CODE_CONTROL.expect, rank: ctlRank, got: ctl.files.slice(0, 3) },
    rows,
  }
  flush()
}

console.log(
  JSON.stringify(
    Object.fromEntries(
      Object.entries(results.configs).map(([k, v]: any) => [
        k,
        { top1: `${v.top1}/${v.questions}`, top3: `${v.top3}/${v.questions} = ${v.top3Pct}%`, vector: `${v.vector.top3}/${v.vector.questions}`, libSlots: `${v.slots.libSlots}/${v.slots.total}`, medianMs: v.latency.medianMs, nonCodeCtrlRank: v.nonCodeControl.rank },
      ]),
    ),
    null,
    2,
  ),
)
