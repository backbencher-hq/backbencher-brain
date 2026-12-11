// Draw the seeded hand-audit sample from the FINAL classifier's population.
// Same seed as every other draw in this lane, so the sample is reproducible.
import { readFileSync, writeFileSync } from "node:fs"

const OUT = "<corpus-root>/mcp/backbencher-brain/validation/tools/bb_patterns/work/patt021"
const d = JSON.parse(readFileSync(`${OUT}/final.json`, "utf8"))
const SEED = Number(process.argv[2] ?? 20261210)
const N = Number(process.argv[3] ?? 40)

function mulberry32(a: number) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rnd = mulberry32(SEED)
const idx = d.rows.map((_: any, i: number) => i)
for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]] }
const sample = idx.slice(0, N).map((i: number) => ({ rank: i, ...d.rows[i] }))
writeFileSync(`${OUT}/sample-final.json`, JSON.stringify({ seed: SEED, n: N, population: d.rows.length, sample }, null, 1))
for (const [k, x] of sample.entries()) {
  console.log(`${k + 1}. ${x.sym} | ${x.verdict} | ${x.basis ?? "-"} | @${x.file}:${x.line}${x.recv ? " recv=" + x.recv : ""}`)
  for (const e of (x.examples ?? []).slice(0, 2)) console.log(`    -> ${e.file}:${e.line} | ${String(e.code).slice(0, 95)}`)
}
