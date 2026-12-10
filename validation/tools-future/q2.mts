// Robust criterion-6 probe: extract candidate paths with ONE flexible matcher,
// then compare against known-correct files from the index.
import { spawnSync } from "node:child_process"
const ROOT = "<corpus-root>/SampleApp"; const cwd = process.cwd()

const Q: Array<[string,string]> = [
  ["StripeService","lib/services/pms/stripe_service.dart"],
  ["DeepLinkHandler","lib/core/deep_link_handler.dart"],
  ["ThemeColors","lib/theme/theme_colors.dart"],
  ["EnvironmentConfig","lib/services/config/environment_config.dart"],
  ["UploadService","lib/services/upload/upload_service.dart"],
  ["AdDiscoveryCubit","lib/bloc/ads/ad_discovery_cubit.dart"],
  ["AdManagementBloc","lib/bloc/ads/ad_management_bloc.dart"],
  ["TranslationServiceImpl","lib/services/content/translation_service_impl.dart"],
]

function run(tool: string, args: Record<string, unknown>, timeout = 200_000): string {
  const r = spawnSync("npx", ["tsx","src/cli/index.ts","tool",tool,"--dir",ROOT,"--args",JSON.stringify(args)],
    { cwd, encoding:"utf8", timeout, env:{...process.env, BB_NO_AUTO_REFRESH:"1"} })
  return `${r.stdout ?? ""}`
}

// A path candidate = any token containing a slash and ending in a source extension,
// with an optional :line suffix. The tools interleave these with prose/brackets.
const EXT = /\.(dart|ts|tsx|js|jsx|mjs|py|go|java|kt|rs|rb|swift|cs|cpp|c|php)/
function candidates(out: string): string[] {
  const res: string[] = []
  for (const tok of out.split(/[\s,()]+/)) {
    const t = tok.replace(/:\d+(-\d+)?$/, "")
    if (!t.includes("/")) continue
    if (!EXT.test(t)) continue
    if (t.startsWith("[") || t.startsWith("#")) continue
    if (!res.includes(t)) res.push(t)
  }
  return res
}

let t1 = 0, t3 = 0
const rows: string[] = []
for (const [q, want] of Q) {
  const got = candidates(run("bb_search", { query: q, limit: 3 }))
  const rank = got.findIndex((g) => g === want || g.endsWith("/" + want) || want.endsWith("/" + g))
  const r = rank === -1 ? null : rank + 1
  if (r === 1) t1++
  if (r !== null && r <= 3) t3++
  rows.push(`${q.padEnd(22)} rank=${String(r ?? "-").padStart(2)}  top3=[${got.slice(0,3).join(", ") || "none"}]`)
}
console.log(rows.join("\n"))
console.log(`\nbb_search  top1=${t1}/${Q.length} (${(t1/Q.length*100).toFixed(0)}%)  top3=${t3}/${Q.length} (${(t3/Q.length*100).toFixed(0)}%)`)
