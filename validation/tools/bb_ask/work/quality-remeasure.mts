// QUALITY RE-MEASUREMENT — the 19-question card, through the REAL handler.
//
// WHY THIS FILE EXISTS. The prior report card (`QUALITY.md`) measured 26.3% top-3 when
// embedding coverage was 2.6%. Coverage is now ~100% and the Lead's 8-question sample got
// 0/8. This harness puts the WHOLE 19-question card on the record, because that number is
// what the campaign is judged on.
//
// HOW IT MEASURES (the things that make the number trustworthy):
//   · The REAL product door: `npx tsx src/cli/index.ts tool bb_ask` with BB_NO_AUTO_REFRESH=1.
//     Not a probe that reimplements search — a probe that disagrees with the tool is this
//     campaign's most repeated error.
//   · `limit:3` — the metric IS "is the right file in the top three", so three rows is the
//     exact question. A 4th row could not change the verdict.
//   · Rank comes from the answer's OWN ranked `--- File: <path> (Line N) ---` headers, in
//     the order the tool printed them. Not from a set, and not from a mention in prose.
//   · The accept-set is `expect` PLUS each question's `also[]` — identical to the prior card,
//     so 26.3% and today's number are comparable. A feature may legitimately live in >1 file.
//   · EVery returned file counts, docs included. Dropping docs would flatter the tool.
//   · Corpus counts are printed beside the result (SampleApp is LIVE — SYS-014) so the number
//     is never quoted without the corpus it was measured on.
//
// Run:  npx tsx validation/tools/bb_ask/work/quality-remeasure.mts
// Writes incrementally, so a killed lane still leaves the rows it earned.

import { spawnSync } from "node:child_process"
import { existsSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, "..", "..", "..", "..")
const TARGET = process.env.SAMPLEAPP ?? "<corpus-root>/SampleApp"
const LABEL = process.env.REMEASURE_LABEL ?? "remeasured"
const OUT = path.join(HERE, `REMEASURE-${LABEL}.json`)
const LIMIT = 3

type Q = { q: string; expect: string; also: string[] }

// The 19 scorable questions, verbatim from QUALITY.md §2.1, with the same `also[]` accept
// lists the prior card used. Row 20 (`!!!`) is ASK-010's wordless probe, not a scorable
// question, so the denominator is 19.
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

const norm = (p: string) => p.replace(/^\.\//, "").replace(/\\/g, "/")

// Corpus rot is a measurement failure, not a tool failure: if an expected file no longer
// exists the question cannot be scored and quoting a rate over it would be a lie.
for (const item of QUESTIONS) {
  if (!existsSync(path.join(TARGET, item.expect))) {
    console.error(`CORPUS ROT: expected file no longer exists: ${item.expect}`)
    process.exit(3)
  }
}

/** Ranked file list from the answer's own `--- File: <path> (Line N) ---` headers. */
function rankedFiles(stdout: string): string[] {
  const out: string[] = []
  const lines = stdout.split("\n")
  for (const line of lines) {
    const m = /^--- File: (.+?) \(Line \d+\) ---$/.exec(line.trim())
    if (!m) continue
    const p = norm(m[1].trim())
    if (!out.includes(p)) out.push(p)
  }
  return out
}

/** Corpus counts, printed beside every number (SampleApp is LIVE — SYS-014). */
function corpus(): Record<string, number> {
  const db = process.env.HOME + `/.bb/projects/${process.env.SAMPLEAPP_ID}/brain.db`
  if (!process.env.SAMPLEAPP_ID || !existsSync(db)) return {}
  const q = (sql: string) => {
    const r = spawnSync("sqlite3", [`file:${db}?mode=ro`, sql], { encoding: "utf8" })
    return Number((r.stdout ?? "").trim()) || 0
  }
  return {
    symbols: q("SELECT COUNT(*) FROM brain_symbol"),
    files: q("SELECT COUNT(*) FROM brain_file"),
    embeddings: q("SELECT COUNT(*) FROM brain_semantic_embedding"),
    codeVectors: q(
      "SELECT COUNT(*) FROM brain_semantic_embedding e JOIN brain_symbol s ON s.id=e.entity_id JOIN brain_file f ON f.id=s.file_id WHERE f.relative_path LIKE '%.dart' OR f.relative_path LIKE '%.ts' OR f.relative_path LIKE '%.tsx' OR f.relative_path LIKE '%.js' OR f.relative_path LIKE '%.py'",
    ),
  }
}

function askOnce(question: string) {
  const t0 = Date.now()
  const r = spawnSync(
    "npx",
    ["tsx", path.join(REPO, "src/cli/index.ts"), "tool", "bb_ask", "--dir", TARGET, "--args", JSON.stringify({ query: question, limit: LIMIT })],
    { encoding: "utf8", env: { ...process.env, BB_NO_AUTO_REFRESH: "1" }, timeout: 300_000, maxBuffer: 32 * 1024 * 1024 },
  )
  const raw = `${r.stdout ?? ""}${r.stderr ?? ""}`
  const method = /method=([a-z-]+)/.exec(raw)?.[1] ?? "?"
  return { files: rankedFiles(raw), method, ms: Date.now() - t0, exit: r.status ?? -1, raw }
}

const rankOf = (files: string[], expect: string, also: string[]): number | null => {
  const wanted = [expect, ...also].map(norm)
  for (let i = 0; i < files.length; i++) {
    if (wanted.some((w) => files[i] === w || files[i].endsWith("/" + w))) return i + 1
  }
  return null
}

const corpusBefore = corpus()
const rows: any[] = []
const startedAt = new Date().toISOString()

const flush = () =>
  writeFileSync(
    OUT,
    JSON.stringify(
      { label: LABEL, limit: LIMIT, startedAt, measuredAt: new Date().toISOString(), target: TARGET, corpusBefore, corpusAfter: corpus(), rows, summary: summarize() },
      null,
      2,
    ),
  )

function summarize() {
  const n = rows.length
  if (!n) return null
  const t1 = rows.filter((r) => r.rank === 1).length
  const t3 = rows.filter((r) => r.rank !== null && r.rank <= 3).length
  return {
    questions: n,
    top1: t1,
    top1Pct: Math.round((t1 / n) * 1000) / 10,
    top3: t3,
    top3Pct: Math.round((t3 / n) * 1000) / 10,
    methods: [...new Set(rows.map((r) => r.method))],
    top3Questions: rows.filter((r) => r.rank !== null && r.rank <= 3).map((r) => r.q),
  }
}

for (const item of QUESTIONS) {
  const ask = askOnce(item.q)
  const rank = rankOf(ask.files, item.expect, item.also)
  rows.push({
    q: item.q,
    expect: item.expect,
    also: item.also,
    rank,
    top1: rank === 1,
    top3: rank !== null && rank <= 3,
    method: ask.method,
    ms: ask.ms,
    exit: ask.exit,
    answerFiles: ask.files,
    // The first three results the tool actually delivered, for the report's "where did it go".
    got: ask.files.slice(0, 3),
  })
  flush()
  process.stderr.write(
    `[${rows.length}/${QUESTIONS.length}] rank=${rank ?? "-"} method=${ask.method} ${ask.ms}ms  ${item.q}\n  want ${item.expect}\n  got  ${ask.files.slice(0, 3).join(" | ") || "(nothing)"}\n`,
  )
}

const s = summarize()!
console.log(JSON.stringify({ questions: s.questions, top1: `${s.top1}/${s.questions}`, top3: `${s.top3}/${s.questions} = ${s.top3Pct}%`, methods: s.methods, corpusBefore, out: OUT }, null, 2))
