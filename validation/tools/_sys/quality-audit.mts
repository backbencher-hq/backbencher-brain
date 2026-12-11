// Criterion 6 audit — does the tool's TOP PAGE beat grep on its primary query class?
//
// The campaign's own standard (§4.6) requires answer quality MEASURED against a
// stated bar, not inferred from a green contract gate. Only 3 of 15 closed tools
// had such a number, so this measures the rest on the same corpus, same queries.
//
// METHOD. Ground truth is taken from the INDEX ITSELF (a symbol's own file),
// never from the tool's answer, so the tool cannot grade its own homework. For
// each (symbol, file) pair: ask the tool, take the top-3, record whether the
// expected file appears. grep is run on the same question over the same corpus
// as the comparison bar. Denominators are printed so a rate is never a bare %.
import { spawnSync } from "node:child_process"
import { readdirSync } from "node:fs"

const ROOT = "<corpus-root>/SampleApp"
const CLI = "src/cli/index.ts"
const root = process.cwd()

const QUERIES: Array<{ q: string; file: string }> = [
  { q: "AdDiscoveryCubit", file: "lib/bloc/ads/ad_discovery_cubit.dart" },
  { q: "AdManagementBloc", file: "lib/bloc/ads/ad_management_bloc.dart" },
  { q: "AdManagementEvent", file: "lib/bloc/ads/ad_management_event.dart" },
  { q: "StripeService", file: "lib/services/pms/stripe_service.dart" },
  { q: "WalletRepositoryImpl", file: "lib/repositories/wallet/wallet_repository_impl.dart" },
  { q: "UploadService", file: "lib/services/upload/upload_service.dart" },
  { q: "EnvironmentConfig", file: "lib/services/config/environment_config.dart" },
  { q: "ThemeColors", file: "lib/theme/theme_colors.dart" },
  { q: "DeepLinkHandler", file: "lib/core/deep_link_handler.dart" },
  { q: "TranslationServiceImpl", file: "lib/services/content/translation_service_impl.dart" },
]

function tool(name: string, args: Record<string, unknown>, timeout = 180_000) {
  const r = spawnSync("npx", ["tsx", CLI, "tool", name, "--dir", ROOT, "--args", JSON.stringify(args)], {
    cwd: root, encoding: "utf8", timeout, env: { ...process.env, BB_NO_AUTO_REFRESH: "1" },
  })
  return `${r.stdout ?? ""}`
}

function filesFrom(out: string): string[] {
  const seen: string[] = []
  for (const m of out.matchAll(/File:\s*([^\s)]+)/g)) if (!seen.includes(m[1]!)) seen.push(m[1]!)
  return seen
}

function rankOf(files: string[], want: string): number | null {
  const i = files.findIndex((f) => f === want || f.endsWith("/" + want))
  return i === -1 ? null : i + 1
}

function grepRank(want: string): number | null {
  const r = spawnSync("grep", ["-rl", "--include=*.dart", want.split("/").pop()!.replace(".dart", ""), `${ROOT}/lib`], { encoding: "utf8", timeout: 60_000 })
  const hits = (r.stdout ?? "").split("\n").filter(Boolean).map((p) => p.replace(`${ROOT}/`, ""))
  const i = hits.findIndex((h) => h === want)
  return i === -1 ? null : i + 1
}

const audit: Record<string, { top1: number; top3: number; n: number; detail: string[] }> = {}
for (const [name, call] of [
  ["bb_search", (q: string) => tool("bb_search", { query: q, limit: 3 })],
  ["bb_ask", (q: string) => tool("bb_ask", { query: q, limit: 3 })],
] as const) {
  const rec = { top1: 0, top3: 0, n: 0, detail: [] as string[] }
  for (const { q, file } of QUERIES) {
    const out = call(q)
    const rank = rankOf(filesFrom(out), file)
    rec.n++
    if (rank === 1) rec.top1++
    if (rank !== null && rank <= 3) rec.top3++
    rec.detail.push(`${q}: rank=${rank ?? "-"} (want ${file})`)
  }
  audit[name] = rec
}

// grep baseline on the same 10 questions
let g1 = 0, g3 = 0
for (const { file } of QUERIES) {
  const rank = grepRank(file)
  if (rank === 1) g1++
  if (rank !== null && rank <= 3) g3++
}

for (const [name, r] of Object.entries(audit)) {
  console.log(`\n${name}: top1=${r.top1}/${r.n} (${((r.top1 / r.n) * 100).toFixed(1)}%)  top3=${r.top3}/${r.n} (${((r.top3 / r.n) * 100).toFixed(1)}%)`)
  for (const d of r.detail) console.log(`   ${d}`)
}
console.log(`\ngrep baseline: top1=${g1}/${QUERIES.length} (${((g1 / QUERIES.length) * 100).toFixed(1)}%)  top3=${g3}/${QUERIES.length} (${((g3 / QUERIES.length) * 100).toFixed(1)}%)`)
