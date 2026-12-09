// QUALITY harness — does bb_ask put the RIGHT FILE in the top 3, and does rg do better?
//
// WHAT THIS IS. The owner's question is not "is bb_ask honest" (that is ASK-002..011) but
// "is bb_ask USEFUL". A tool that declares its own weakness and then returns the wrong file
// is honest and worthless. This harness measures usefulness the only way that settles it:
// 20 real questions about a real codebase, each with a known correct file, and a hit-rate
// at rank 1 and rank 3 — beside the same measurement for `rg` with the same words.
//
// WHY A FIXED QUESTION SET WITH HAND-CHOSEN ANSWERS. Because "the right file" has to be
// decided by someone reading the codebase, not by the tool under test. Each `expect` path
// was found by reading SampleApp and confirmed to exist on disk; the harness fails loudly if
// an expected path has been moved or deleted, so the corpus cannot silently rot.
//
// WHY BOTH rank1 AND rank3. A tool that puts the right file third is still usable by a
// reader skimming five results; one that puts it 11th is not. Reporting only rank1 would
// understate a decent tool; reporting only "found anywhere in 5" would overstate a bad one.
//
// HOW bb_ask IS CALLED. Through the CLI tool door (`npx tsx src/cli/index.ts tool bb_ask`),
// the same entry a user has, with the SampleApp index read-only. `rg` is called with the
// question's own content words joined as an alternation, exactly what a competent grep user
// would type, and its FIRST file is its rank-1 answer while its first three are its rank-3.
//
// Output: validation/tools/bb_ask/QUALITY.json, plus a markdown table on stdout.
//
// Run:
//   source validation/tools/bb_ask/work/ask-env.sh
//   npx tsx validation/tools/bb_ask/work/quality-hitrate.mts
import { spawnSync } from "node:child_process"
import { existsSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, "..", "..", "..", "..")
const LABEL = process.env.QUALITY_LABEL ?? "default-ceiling"
const OUT = path.join(process.env.QUALITY_OUT_DIR ?? path.join(REPO, "validation", "tools", "bb_ask"), `QUALITY-${LABEL}.json`)
const TARGET = process.env.SAMPLEAPP ?? "<corpus-root>/SampleApp"

type Q = {
  /** The question a user would actually ask. */
  q: string
  /** The file a competent engineer should be shown. Verified to exist below. */
  expect: string
  /** Why that file is the right answer — one line, so the corpus is auditable. */
  why: string
  /** Extra alternative files that are equally correct (a feature has >1 home). */
  also?: string[]
}

// 20 questions. Deliberately mixed: some name a domain concept, some name a verb, some are
// phrased the way a new maintainer would ask, and one is punctuation-only (the ASK-010 shape)
// so the corpus records what happens there too.
const QUESTIONS: Q[] = [
  { q: "where is payment verified", expect: "lib/services/pms/stripe_service.dart", why: "Stripe verification lives in the PMS stripe service", also: ["lib/bloc/pms/stripe_payment_cubit.dart"] },
  { q: "how is wallet balance recomputed", expect: "lib/repositories/wallet/wallet_repository_impl.dart", why: "wallet repository owns balance reads", also: ["lib/ui/screens/wallet/wallet_screen.dart"] },
  { q: "where are review photos uploaded", expect: "lib/services/upload/upload_service.dart", why: "uploads go through the upload service", also: ["lib/services/upload/firebase_upload_service.dart"] },
  { q: "how does the auth interceptor work", expect: "lib/services/api/api_client.dart", why: "the Dio client carries the interceptor", also: [] },
  { q: "how is the business discovery map ranked", expect: "lib/services/discovery/business_deduplicator.dart", why: "discovery ranking/dedupe", also: ["lib/ui/screens/disc/discovery/discovery_screen.dart"] },
  { q: "how is the order number generated", expect: "lib/services/oms/order_service.dart", why: "OMS owns order numbering", also: [] },
  { q: "where is the firebase token refreshed", expect: "lib/services/auth/auth_repository.dart", why: "auth repository refreshes the ID token", also: [] },
  { q: "how are push notifications handled in the foreground", expect: "lib/services/notification/fcm_notification_service.dart", why: "FCM foreground handling", also: [] },
  { q: "where is the subscription billing history loaded", expect: "lib/features/settings/subscription/widgets/billing_history_list.dart", why: "the billing history widget", also: ["lib/features/settings/subscription/cubit/subscription_management_cubit.dart"] },
  { q: "how is the search radius configured", expect: "lib/services/config/environment_config.dart", why: "radius comes from environment config", also: ["lib/core/utils/geo_math.dart"] },
  { q: "where are location queries written", expect: "lib/services/database/queries/location_queries.dart", why: "location queries module", also: [] },
  { q: "how does the translation service work", expect: "lib/services/content/translation_service_impl.dart", why: "translation implementation", also: ["lib/services/fms/fms_service.dart"] },
  { q: "where is the theme defined", expect: "lib/theme/theme_colors.dart", why: "theme colours", also: [] },
  { q: "how is analytics tracked", expect: "lib/services/analytics/user_analytics_service.dart", why: "user analytics service", also: [] },
  { q: "where is the geofence calculated", expect: "lib/services/location/geofence_calculation_service.dart", why: "geofence calculation", also: [] },
  { q: "how does the icebreaker chat repository work", expect: "lib/repositories/connections/icebreaker/icebreaker_repository.dart", why: "icebreaker repository", also: ["lib/repositories/connections/icebreaker/icebreaker_repository_impl.dart"] },
  { q: "where is the refund repository implemented", expect: "lib/repositories/wallet/refund_repository_impl.dart", why: "refund implementation", also: [] },
  { q: "how is the business registration service structured", expect: "lib/services/business/business_registration_service.dart", why: "business registration", also: [] },
  { q: "where is the deep link handler", expect: "lib/core/deep_link_handler.dart", why: "deep link handling", also: [] },
  { q: "!!!", expect: "(none)", why: "ASK-010: a wordless query has no correct answer; recorded to expose confident matches" },
]

const norm = (p: string) => p.replace(/^\.\//, "").replace(/\\/g, "/")

// Fail loudly if an expected file has moved, so the corpus cannot silently rot.
for (const item of QUESTIONS) {
  if (item.expect === "(none)") continue
  const abs = path.join(TARGET, item.expect)
  if (!existsSync(abs)) {
    console.error(`CORPUS ROT: expected file no longer exists: ${item.expect}`)
    process.exit(3)
  }
}

/** Parse the file paths out of a bb_ask answer, in ranked order. */
function filesFromAsk(stdout: string): string[] {
  const out: string[] = []
  // Answers cite files as `--- File: <path> (Line N) ---`. Every returned file counts,
  // INCLUDING markdown/docs: a doc page ranked above the source is part of the ranking
  // the tool actually delivers, and dropping it here would flatter the measurement.
  const re = /([A-Za-z0-9_@./-]+\.(?:dart|ts|tsx|js|mjs|py|go|rs|rb|java|md|mdx|txt|json|yaml|yml|sql))(?::\d+)?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(stdout))) {
    const p = norm(m[1])
    if (!out.includes(p)) out.push(p)
  }
  return out
}

function askOnce(question: string): { files: string[]; route: string; raw: string; ms: number } {
  const t0 = Date.now()
  const r = spawnSync(
    "npx",
    ["tsx", path.join(REPO, "src/cli/index.ts"), "tool", "bb_ask", "--dir", TARGET, "--args", JSON.stringify({ query: question })],
    { encoding: "utf8", env: { ...process.env, BB_NO_AUTO_REFRESH: "1" }, timeout: 240_000, maxBuffer: 32 * 1024 * 1024 },
  )
  const raw = `${r.stdout ?? ""}${r.stderr ?? ""}`
  const route = /method=([a-z-]+)/.exec(raw)?.[1] ?? "?"
  return { files: filesFromAsk(raw), route, raw, ms: Date.now() - t0 }
}

function rgOnce(question: string): { files: string[]; raw: string } {
  // What a competent grep user types: the question's content words as an alternation,
  // case-insensitive, code files only, excluding generated l10n noise.
  const words = question
    .toLowerCase()
    .split(/[^a-z_]+/)
    .filter((w) => w.length > 2 && !["the", "how", "does", "where", "are", "and", "for", "work", "works"].includes(w))
  if (words.length === 0) return { files: [], raw: "" }
  const pattern = words.join("|")
  const r = spawnSync("rg", ["-l", "-i", "--no-messages", "-g", "*.dart", "-g", "!**/l10n/**", "-g", "!**/*.g.dart", "-g", "!**/build/**", pattern, "lib"], {
    cwd: TARGET,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  })
  const files = (r.stdout ?? "").split("\n").map((s) => norm(s.trim())).filter(Boolean)
  return { files, raw: files.join("\n") }
}

const rankOf = (files: string[], expect: string, also: string[] = []): number | null => {
  const wanted = [expect, ...also].map(norm)
  for (let i = 0; i < files.length; i++) {
    if (wanted.some((w) => files[i] === w || files[i].endsWith("/" + w))) return i + 1
  }
  return null
}

const rows: any[] = []
for (const item of QUESTIONS) {
  const isWordless = item.expect === "(none)"
  const ask = askOnce(item.q)
  const rg = rgOnce(item.q)
  const askRank = isWordless ? null : rankOf(ask.files, item.expect, item.also)
  const rgRank = isWordless ? null : rankOf(rg.files, item.expect, item.also)
  rows.push({
    q: item.q,
    expect: item.expect,
    why: item.why,
    route: ask.route,
    askMs: ask.ms,
    askRank,
    askTop3: askRank !== null && askRank <= 3,
    askFilesTop5: ask.files.slice(0, 5),
    rgRank,
    rgTop3: rgRank !== null && rgRank <= 3,
    rgFilesTop5: rg.files.slice(0, 5),
    verdict: isWordless
      ? "n/a — wordless"
      : askRank !== null && askRank <= 3
        ? rgRank !== null && rgRank <= 3
          ? "both"
          : "bb_ask wins"
        : rgRank !== null && rgRank <= 3
          ? "GREP WINS — DEFECT"
          : "neither",
  })
  process.stderr.write(`  ${item.q.slice(0, 42).padEnd(42)} ask=${askRank ?? "-"} rg=${rgRank ?? "-"} ${rows[rows.length - 1].verdict}\n`)
}

const scored = rows.filter((r) => r.expect !== "(none)")
const n = scored.length
const askTop1 = scored.filter((r) => r.askRank === 1).length
const askTop3 = scored.filter((r) => r.askTop3).length
const rgTop1 = scored.filter((r) => r.rgRank === 1).length
const rgTop3 = scored.filter((r) => r.rgTop3).length
const grepWins = scored.filter((r) => r.verdict === "GREP WINS — DEFECT")

const summary = {
  label: LABEL,
  embeddingTimeoutMs: process.env.BB_EMBEDDING_TIMEOUT_MS ?? "(default 2000)",
  measuredAt: new Date().toISOString(),
  target: TARGET,
  questions: n,
  bbAsk: { top1: askTop1, top1Pct: Math.round((askTop1 / n) * 1000) / 10, top3: askTop3, top3Pct: Math.round((askTop3 / n) * 1000) / 10 },
  rg: { top1: rgTop1, top1Pct: Math.round((rgTop1 / n) * 1000) / 10, top3: rgTop3, top3Pct: Math.round((rgTop3 / n) * 1000) / 10 },
  grepWinsCount: grepWins.length,
  grepWins: grepWins.map((r) => ({ q: r.q, expect: r.expect, askRank: r.askRank, rgRank: r.rgRank })),
  routes: [...new Set(rows.map((r) => r.route))],
  rows,
}

writeFileSync(OUT, JSON.stringify(summary, null, 2))
console.log(JSON.stringify({ questions: n, bb_ask: summary.bbAsk, rg: summary.rg, grepWins: grepWins.length, routes: summary.routes }, null, 2))
