// ASK-017 gate — the scan-cap sentence must be DERIVED from the scan, not asserted.
//
// The defect: quick-answer.ts hardcoded "candidates are a deterministic prefix of
// the embedding table (ordered by entity_id)" whenever the scan was capped. That
// was true only while the window was always ORDER BY entity_id. Once the order
// became selectable it became a claim nobody had measured — and it is exactly the
// sentence a reader uses to judge whether an answer is biased.
//
// This asserts the PROPERTY: for both scan orders, the emitted sentence must name
// the order that actually ran and must state the sample fraction. A sentence that
// says "prefix"/"entity_id" while hash order is active is the defect.
import { spawnSync } from "node:child_process"

const root = process.cwd()
const run = (env: Record<string, string>, query: string) => {
  const r = spawnSync(
    "npx",
    ["tsx", "src/cli/index.ts", "tool", "bb_ask", "--dir", "<corpus-root>/SampleApp", "--args", JSON.stringify({ query, limit: 2 })],
    { cwd: root, encoding: "utf8", timeout: 240_000, env: { ...process.env, BB_NO_AUTO_REFRESH: "1", ...env } },
  )
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`
  // Stop at the sentence's own terminator, not at the first "." — the fraction
  // contains a decimal point ("7.6%") and the old extractor cut there.
  const m = out.match(/scan cap[^\n]*?of the pool\)[^\n]*/)
  return m ? m[0] : ""
}

let pass = 0
const failures: string[] = []
const check = (n: string, c: boolean, d = "") => {
  if (c) { pass++; console.log(`  ok: ${n}`) } else { failures.push(`${n} — ${d}`); console.log(`  FAIL: ${n} — ${d}`) }
}

const entity = run({ BB_ASK_SCAN_ORDER: "entity" }, "payment verified")
console.log(`  entity: ${entity.slice(0, 150)}`)
check("entity order: the sentence says it is a path PREFIX (true for this order)", /prefix/i.test(entity), entity)
check("entity order: the sentence names entity_id (true for this order)", /entity_id/i.test(entity), entity)
check("entity order: the sample fraction is stated", /\d+ of [\d,]+ (?:code )?vectors \(\d+\.\d+% of the pool\)/.test(entity), entity)
// The property is that entity order is not described as a RANDOM sample. The
// earlier assertion tested for the word "sample" anywhere, which the trailing
// clause ("results are bounded by this sample") legitimately contains in BOTH
// orders — a gate bug, not a product bug. Test the CLAIM about the window.
check(
  "entity order: it does NOT describe a random/hash sample",
  !/PSEUDO-RANDOM|hash order/i.test(entity) && /prefix/i.test(entity),
  entity,
)

const hash = run({ BB_ASK_SCAN_ORDER: "hash" }, "payment verified")
console.log(`  hash:   ${hash.slice(0, 150)}`)
check("hash order: the sentence says SAMPLE, not prefix", /SAMPLE/i.test(hash), hash)
check("hash order: it does NOT claim entity_id order (the ASK-017 lie)", !/entity_id/i.test(hash), hash)
check("hash order: the sample fraction is stated", /\d+ of [\d,]+ (?:code )?vectors \(\d+\.\d+% of the pool\)/.test(hash), hash)

const code = run({ BB_ASK_SCAN_ORDER: "hash", BB_ASK_SCAN_CODE_ONLY: "1" }, "payment verified")
console.log(`  code:   ${code.slice(0, 170)}`)
check("code pool: the sentence names the CODE pool it scanned", /code vectors/i.test(code), code)
check("code pool: the ceiling is stated, so 26% cannot read as 'everything'", /\(\d+\.\d+% of the pool\)/.test(code), code)

console.log(`\nASK-017: ${failures.length === 0 ? "VERIFIED" : "RED"} (${pass}/${pass + failures.length} passed)`)
if (failures.length) process.exit(1)
