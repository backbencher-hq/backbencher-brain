// Criterion-6 quality probe: does the tool's TOP PAGE contain the known-correct file?
// Ground truth comes from the INDEX (a symbol's own file), never from the tool's answer.
import { spawnSync } from "node:child_process"
const ROOT = "<corpus-root>/SampleApp"; const cwd = process.cwd()
const Q = [
  ["StripeService","lib/services/pms/stripe_service.dart"],
  ["DeepLinkHandler","lib/core/deep_link_handler.dart"],
  ["ThemeColors","lib/theme/theme_colors.dart"],
  ["EnvironmentConfig","lib/services/config/environment_config.dart"],
  ["UploadService","lib/services/upload/upload_service.dart"],
  ["AdDiscoveryCubit","lib/bloc/ads/ad_discovery_cubit.dart"],
  ["AdManagementBloc","lib/bloc/ads/ad_management_bloc.dart"],
  ["TranslationServiceImpl","lib/services/content/translation_service_impl.dart"],
]
function call(tool: string, args: any) {
  const r = spawnSync("npx", ["tsx","src/cli/index.ts","tool",tool,"--dir",ROOT,"--args",JSON.stringify(args)],
    { cwd, encoding:"utf8", timeout:200_000, env:{...process.env, BB_NO_AUTO_REFRESH:"1"} })
  return `${r.stdout ?? ""}`
}
// bb_search prints:  <name> [kind] <path>:<line> (<lang>)
function paths(out: string): string[] {
  const res: string[] = []
  for (const line of out.split("\n")) {
    const m = line.match(/\]\s+([^\s:]+\.(?:dart|ts|tsx|js|py|go)):\d+/)
    if (m && !res.includes(m[1]!)) res.push(m[1]!)
  }
  return res
}
let t1=0, t3=0
for (const [q, want] of Q) {
  const got = paths(call("bb_search", { query: q, limit: 3 }))
  const rank = got.indexOf(want) + 1 || null
  if (rank===1) t1++
  if (rank && rank<=3) t3++
  console.log(`${q.padEnd(22)} rank=${String(rank ?? "-").padStart(2)}  got=${got.slice(0,2).join(", ") || "<none>"}`)
}
console.log(`\nbb_search  top1=${t1}/${Q.length} (${(t1/Q.length*100).toFixed(0)}%)  top3=${t3}/${Q.length} (${(t3/Q.length*100).toFixed(0)}%)`)
