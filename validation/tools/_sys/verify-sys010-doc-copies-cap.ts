// SYS-010 (bb_doc half) — a truncated copy scan must declare itself.
//
// The defect: doc-engine.ts scans name copies with `LIMIT RESOLUTION_CAP (200)`
// and published `copies: 200` as if it were the number of copies that EXIST.
// `dispose` on SampleApp has 223, so the answer said "200" while `subjects: 199`
// — and nothing distinguished that from a symbol that really has 200 copies.
// The answer was a true statement about the query and a false one about the code.
//
// This asserts the PROPERTY on both sides: a capped name must say so, and a
// name under the cap must NOT (a flag that is always true is not a declaration).
import { spawnSync } from "node:child_process"

const root = process.cwd()
const scopeOf = (target: string) => {
  const r = spawnSync(
    "npx",
    ["tsx", "src/cli/index.ts", "tool", "bb_doc", "--dir", "<corpus-root>/SampleApp", "--args", JSON.stringify({ mode: "symbol", target, format: "json" })],
    { cwd: root, encoding: "utf8", timeout: 240_000, env: { ...process.env, BB_NO_AUTO_REFRESH: "1" } },
  )
  const out = `${r.stdout ?? ""}`
  const i = out.indexOf("{")
  const j = out.lastIndexOf("}")
  if (i < 0 || j < 0) return null
  try { return (JSON.parse(out.slice(i, j + 1)).quality ?? {}).scope ?? null } catch { return null }
}

let pass = 0
const failures: string[] = []
const check = (n: string, c: boolean, d = "") => {
  if (c) { pass++; console.log(`  ok: ${n}`) } else { failures.push(`${n} — ${d}`); console.log(`  FAIL: ${n} — ${d}`) }
}

const hub = scopeOf("dispose") // 223 copies on this corpus, above the 200 cap
console.log(`  dispose: ${JSON.stringify(hub)}`)
check("a capped copy scan DECLARES copiesCapped", hub?.copiesCapped === true, JSON.stringify(hub))
check("the declared copies equals the cap, not the truth (so the flag is what makes it honest)", hub?.copies === 200, String(hub?.copies))

const small = scopeOf("StripeService")
console.log(`  StripeService: ${JSON.stringify(small)}`)
check("a scan UNDER the cap reports copiesCapped:false (the flag is not always-true)", small?.copiesCapped === false, JSON.stringify(small))
check("an uncapped scan's copies is its real count", typeof small?.copies === "number" && (small.copies as number) < 200, String(small?.copies))

console.log(`\nSYS-010/bb_doc: ${failures.length === 0 ? "VERIFIED" : "RED"} (${pass}/${pass + failures.length} passed)`)
if (failures.length) process.exit(1)
