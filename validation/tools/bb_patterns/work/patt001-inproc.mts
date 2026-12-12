// PATT-001 in-process work measurement: no CLI startup, no shell. Load is sampled
// before and after so a reader can tell a tool property from a loaded machine.
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync } from "node:fs"
const load = () => readFileSync("/proc/loadavg", "utf8").trim().split(" ").slice(0, 3).join(" ")
const projectId = process.argv[2] ?? "4c7590f1cba319aac298a50453c0ec440f2dc857"
const argsJson = process.argv[3] ?? '{"scope":"all","limit":20}'
const runs = Number(process.argv[4] ?? 6)
console.log("load before:", load())
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const args = JSON.parse(argsJson)
const times: number[] = []
for (let i = 0; i < runs; i++) {
  const t = performance.now()
  const res: any = await handler(args as any, { projectId } as any)
  times.push(performance.now() - t)
  if (i === 0) {
    const text = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
    for (const line of text.split("\n").filter((l: string) => l.startsWith("[scan:") || l.startsWith("[scan-budget:"))) console.log("  " + line.slice(0, 160))
  }
}
console.log("load after: ", load())
const warm = times.slice(1)
const sorted = [...warm].sort((a, b) => a - b)
const med = sorted[Math.floor(sorted.length / 2)]
console.log("wall array (ms):", times.map((t) => t.toFixed(0)).join(", "))
console.log("warm (first discarded) array (ms):", warm.map((t) => t.toFixed(0)).join(", "))
console.log(`warm median = ${med.toFixed(0)} ms  (min ${sorted[0].toFixed(0)} / max ${sorted[sorted.length-1].toFixed(0)})`)
