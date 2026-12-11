// PATT-021: draw a SEEDED random sample from the go orphan population for hand audit.
//
// The whole-population classifier gives a rate with no sampling error; this sample
// measures the ORACLE's own error, which is the only uncertainty left. The seed is
// fixed and printed so the draw is reproducible by anyone.
import { readFileSync, writeFileSync } from "node:fs"

const WS = "<corpus-root>/mcp/backbencher-brain"
const OUT = `${WS}/validation/tools/bb_patterns/work/patt021`
const N = Number(process.argv[3] ?? 40)
const SEED = Number(process.argv[2] ?? 20261210)

// mulberry32 — small, deterministic, and stated so the draw can be reproduced
function mulberry32(a: number) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const census = JSON.parse(readFileSync(`${OUT}/census-full.json`, "utf8"))
const classified = JSON.parse(readFileSync(`${OUT}/classify-go2.json`, "utf8"))
const byKey = new Map<string, any>()
for (const r of classified.rows) byKey.set(`${r.rule}|${r.file}|${r.line}`, r)

const pop = census.findings.filter((f: any) => f.file.endsWith(".go"))
const rnd = mulberry32(SEED)
// Fisher-Yates over an index array, then take the first N
const idx = pop.map((_: any, i: number) => i)
for (let i = idx.length - 1; i > 0; i--) {
  const j = Math.floor(rnd() * (i + 1))
  ;[idx[i], idx[j]] = [idx[j], idx[i]]
}
const sample = idx.slice(0, N).map((i: number) => {
  const f = pop[i]
  const c = byKey.get(`${f.rule}|${f.file}|${f.line}`) ?? {}
  return { rank: i, ...f, oracle: c.band ?? "?", decls: c.decls ?? null, examples: c.examples ?? [] }
})

writeFileSync(`${OUT}/sample-seed.json`, JSON.stringify({ seed: SEED, n: N, population: pop.length, sample }, null, 1))

console.log(`seed=${SEED} n=${N} population=${pop.length}`)
for (const [k, s] of sample.entries()) {
  console.log(`\n#${k + 1} ${s.rule} ${s.sym ?? "(" + s.file + ")"}`)
  console.log(`   decl ${s.file}:${s.line}  conf=${s.conf}  oracle=${s.oracle}${s.decls !== null ? ` decls=${s.decls}` : ""}`)
  for (const e of s.examples.slice(0, 2)) console.log(`   -> ${e.file}:${e.line}  ${String(e.code).slice(0, 100)}`)
}
