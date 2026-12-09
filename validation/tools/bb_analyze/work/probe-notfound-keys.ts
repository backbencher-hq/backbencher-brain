// probe-notfound-keys.ts — ANLZ-006: does the key set change with the result?
// The handler's own documented rule is "the key set must not change with the
// result", so a consumer can read a field without branching on presence first.
import { callAnalyze } from "./harness"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
const found = await callAnalyze(DIR, { mode: "test_impact", target: "dispose" })
const missing = await callAnalyze(DIR, { mode: "test_impact", target: "zzzDefinitelyNotASymbolZzz" })
const walk = (o: any, p = "", out: string[] = []) => {
  if (o && typeof o === "object" && !Array.isArray(o)) for (const k of Object.keys(o)) walk(o[k], p ? `${p}.${k}` : k, out)
  else out.push(p)
  return out
}
console.log("found isError:", found.isError, "| notFound isError:", missing.isError)
if (!found.json || !missing.json) { console.log("nonjson", found.text.slice(0,200), "|", missing.text.slice(0,200)) }
else {
  const a = new Set(walk(found.json)), b = new Set(walk(missing.json))
  console.log("top-level found:", Object.keys(found.json).join(","))
  console.log("top-level notFound:", Object.keys(missing.json).join(","))
  console.log("in FOUND but not NOT-FOUND:", [...a].filter(x => !b.has(x)).join(", ") || "(none)")
  console.log("in NOT-FOUND but not FOUND:", [...b].filter(x => !a.has(x)).join(", ") || "(none)")
}
