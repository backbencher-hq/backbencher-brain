// SYS-004 — `depthCapped` was computed by the engine and DROPPED by the projection.
//
// THE DEFECT. `graph-engine.ts` computes `depthCapped` (the walk met a node it
// would have expanded, one hop past the depth asked for) and puts it on its own
// summary. The `bb_graph` handler's summary projection never forwarded it, so the
// answer could not say "the store continues past the depth you asked for".
// Measured on SampleApp before the fix: `dispose` answered 54 callers at
// maxDepth:1 and 195 at maxDepth:3, both with `truncated:false` and no field
// distinguishing a capped question from an exhausted one.
//
// WHAT THIS ASSERTS — both sides, because a flag that is always true is not a
// declaration:
//   · a HUB at a shallow depth reports depthCapped:true AND truncated:false
//     (the two channels must not be conflated: nothing inside the requested
//     scope was withheld, so this is a property of the QUESTION),
//   · a symbol with NO deeper edges reports depthCapped:false.
import { spawnSync } from "node:child_process"

const root = process.cwd()
const call = (args: Record<string, unknown>) => {
  const r = spawnSync(
    "npx",
    ["tsx", "src/cli/index.ts", "tool", "bb_graph", "--dir", "<corpus-root>/SampleApp", "--args", JSON.stringify(args)],
    { cwd: root, encoding: "utf8", timeout: 240_000, env: { ...process.env, BB_NO_AUTO_REFRESH: "1" } },
  )
  const out = `${r.stdout ?? ""}`
  try { return JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)) } catch { return null }
}

let pass = 0
const failures: string[] = []
const check = (n: string, c: boolean, d = "") => {
  if (c) { pass++; console.log(`  ok: ${n}`) } else { failures.push(`${n} — ${d}`); console.log(`  FAIL: ${n} — ${d}`) }
}

const hub = call({ symbol: "dispose", direction: "callers", maxDepth: 1 })
console.log(`  hub: ${JSON.stringify(hub?.summary && { t: hub.summary.totalCallers, c: hub.summary.depthCapped, tr: hub.summary.truncated })}`)
check("the answer PUBLISHES depthCapped (it was dropped by the projection)", hub?.summary != null && "depthCapped" in hub.summary, JSON.stringify(Object.keys(hub?.summary ?? {})))
check("a hub at a shallow depth is depthCapped", hub?.summary?.depthCapped === true, String(hub?.summary?.depthCapped))
check(
  "depthCapped is NOT conflated with truncated (nothing in scope was withheld)",
  hub?.summary?.truncated === false,
  String(hub?.summary?.truncated),
)

const leaf = call({ symbol: "title", direction: "callees", maxDepth: 1 })
console.log(`  leaf: ${JSON.stringify(leaf?.summary && { t: leaf.summary.totalCallees, c: leaf.summary.depthCapped })}`)
check(
  "a symbol with no deeper edges is NOT depthCapped (the flag can be false)",
  leaf?.summary?.totalCallees === 0 && leaf?.summary?.depthCapped === false,
  JSON.stringify({ total: leaf?.summary?.totalCallees, capped: leaf?.summary?.depthCapped }),
)

console.log(`\nSYS-004: ${failures.length === 0 ? "VERIFIED" : "RED"} (${pass}/${pass + failures.length} passed)`)
if (failures.length) process.exit(1)
