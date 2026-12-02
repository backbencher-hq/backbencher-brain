/**
 * VUE — WHY DO THE BANDS INVERT? (pass 3, item 2c).
 *
 * The band-informativeness census found `references` ANTI-correlated: the 0.8 band
 * binds 94% and the 0.95 band binds 10%. A confidence that is HIGHER on the rows that
 * do not bind is worse than no confidence: it steers a reader to the wrong rows.
 *
 * This probe splits every (type, band) cell by PROVENANCE (`metadata.sfcDelegated`)
 * and by the producing arm's discriminator, so the defect can be attributed to a
 * code path rather than to a type.
 *
 * CLI: npx tsx script/m14/vue3-band-attribution.ts
 */
import { execFileSync } from "node:child_process"
import { statSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../src/ast/pool-worker"
import { detectLanguageFromPath } from "../../src/ast/language-detection"

const CORPUS_ROOT = path.resolve(process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories")
const MAX_BYTES = 512 * 1024
function argOf(n: string): string | null {
  const i = process.argv.indexOf(n)
  return i !== -1 && i + 1 < process.argv.length ? process.argv[i + 1] : null
}
const OUT = argOf("--out") ?? "validation/m14/measurements/vue3-band-attribution-2026-12-02.json"
const FOCUS = (argOf("--types") ?? "references,exports,uses,extends,calls,imports").split(",")

function population() {
  const files: string[] = []
  let overCap = 0
  for (const e of execFileSync("ls", ["-1", CORPUS_ROOT], { encoding: "utf8" }).split("\n")) {
    if (!e.trim()) continue
    const abs = path.join(CORPUS_ROOT, e)
    let st
    try { st = statSync(abs) } catch { continue }
    if (!st.isDirectory()) continue
    let out = ""
    try { out = execFileSync("git", ["-C", abs, "ls-files", "*.vue"], { encoding: "utf8" }) } catch { continue }
    for (const f of out.split("\n")) {
      if (!f.trim()) continue
      const p = path.join(abs, f)
      let s
      try { s = statSync(p) } catch { continue }
      if (s.size > MAX_BYTES) { overCap++; continue }
      if (detectLanguageFromPath(p) !== "vue") continue
      files.push(p)
    }
  }
  return { files, overCap }
}

async function main() {
  const { files } = population()
  const results: Array<{ rel: string; res: any }> = []
  const declared = new Set<string>()
  for (const f of files) {
    let res: any
    try { res = await parseFile(f, path.dirname(f), { projectRoot: path.dirname(f) }) } catch { continue }
    results.push({ rel: path.relative(CORPUS_ROOT, f), res })
    for (const s of res.symbols ?? []) { const n = String(s.name ?? ""); if (n) declared.add(n) }
  }
  const binds = (t: string) => {
    if (!t) return false
    if (declared.has(t)) return true
    const c = t.lastIndexOf(":"), d = t.lastIndexOf(".")
    return (c !== -1 && declared.has(t.slice(c + 1))) || (d !== -1 && declared.has(t.slice(d + 1)))
  }

  // key: type | conf | delegated? | marker-set
  const cells: Record<string, { total: number; binds: number; samples: string[]; markers: Record<string, number> }> = {}
  for (const { rel, res } of results) {
    for (const r of res.relationships ?? []) {
      const t = String(r.type)
      if (!FOCUS.includes(t)) continue
      const md = r.metadata ?? {}
      const conf = typeof r.confidence === "number" ? String(r.confidence) : "ABSENT"
      const prov = md.sfcDelegated ? "delegate" : "sfc"
      const mk = Object.keys(md).filter((k) => md[k] === true).sort().join("+") || "-"
      const key = `${t}|${conf}|${prov}|${mk}`
      const c = (cells[key] ??= { total: 0, binds: 0, samples: [], markers: {} })
      c.total++
      c.markers[mk] = (c.markers[mk] ?? 0) + 1
      if (binds(String(r.target ?? ""))) c.binds++
      else if (c.samples.length < 6) c.samples.push(`${rel}:${r.line_number ?? "?"} ${String(r.source)} -> ${String(r.target)}`)
    }
  }

  writeFileSync(OUT, JSON.stringify({
    instrument: "script/m14/vue3-band-attribution.ts",
    generatedAt: new Date().toISOString(),
    query: "per (type, confidence, sfcDelegated, true-valued metadata markers) cell: total rows and how many targets bind to a corpus-declared name",
    population: { corpusRoot: CORPUS_ROOT, files: files.length, declaredNames: declared.size },
    cells,
  }, null, 2))

  const W = (s: any, n: number) => String(s).padEnd(n)
  process.stdout.write(W("type", 12) + W("conf", 8) + W("prov", 10) + W("markers", 34) + W("rows", 8) + W("binds", 8) + "%\n")
  for (const [k, c] of Object.entries(cells).sort((a, b) => b[1].total - a[1].total)) {
    const [t, conf, prov, mk] = k.split("|")
    process.stdout.write(W(t, 12) + W(conf, 8) + W(prov, 10) + W(mk, 34) + W(c.total, 8) + W(c.binds, 8) + ((100 * c.binds) / c.total).toFixed(0) + "%\n")
  }
  process.stdout.write("\nFAILING-CELL SAMPLES\n")
  for (const [k, c] of Object.entries(cells)) {
    if (c.binds === 0 && c.total >= 50 && c.samples.length) {
      process.stdout.write(`\n${k}  (${c.total} rows, 0 bind)\n`)
      for (const s of c.samples) process.stdout.write(`   ${s}\n`)
    }
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
