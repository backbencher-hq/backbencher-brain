/**
 * VUE — PER-TYPE CONFIDENCE CENSUS (pass 3, item 2).
 *
 * THE QUESTION. The pass-2 ledger measured the vue column as a whole:
 *   1.0: 3,215 · 0.9: 448 · 0.95: 63 · 0.8: 35 · 0.85: 21 · 0.6: 8
 * and passed no verdict per TYPE. The honesty contract's rule: a paged distribution
 * dominated by sub-0.7 rows is a HEURISTIC, not a fact. So for each relationship type
 * this reports the fraction at 1.0, at >=0.9, below 0.9, and below 0.7, and — the part
 * that matters — WHICH rows sit at the floor, because a floor row is a claim the
 * analyzer could not verify and the reader is entitled to see that it knows.
 *
 * QUERY (stated so it can be re-run verbatim):
 *   for every git-tracked *.vue under BB_CORPUS_ROOT (<=512KB, detectLanguageFromPath
 *   == "vue"): parseFile(), then group every relationship by String(r.type) and
 *   histogram `typeof r.confidence === "number" ? r.confidence : "ABSENT"`.
 *
 * CLI: npx tsx script/m14/vue3-confidence-census.ts [--out f.json]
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
const OUT = argOf("--out") ?? "validation/m14/measurements/vue3-confidence-census-2026-12-02.json"

function population() {
  const files: string[] = []
  const repos: string[] = []
  let overCap = 0
  for (const e of execFileSync("ls", ["-1", CORPUS_ROOT], { encoding: "utf8" }).split("\n")) {
    if (!e.trim()) continue
    const abs = path.join(CORPUS_ROOT, e)
    let st
    try { st = statSync(abs) } catch { continue }
    if (!st.isDirectory()) continue
    let out = ""
    try { out = execFileSync("git", ["-C", abs, "ls-files", "*.vue"], { encoding: "utf8" }) } catch { continue }
    repos.push(e)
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
  return { files, repos, overCap }
}

interface TypeStat {
  rows: number
  conf: Record<string, number>
  at1: number
  ge90: number
  lt90: number
  lt70: number
  absent: number
  evidence: Record<string, number>
  /** sub-0.7 samples — the floor rows, named */
  floorSamples: string[]
  /** rows AT 1.0 that carry a reason to doubt them */
  onePointOhWithHeuristicEvidence: number
}

async function main() {
  const { files, repos, overCap } = population()
  const perType: Record<string, TypeStat> = {}
  let parsed = 0, failed = 0

  for (const f of files) {
    let res: any
    try { res = await parseFile(f, path.dirname(f), { projectRoot: path.dirname(f) }); parsed++ }
    catch { failed++; continue }
    const relRepo = path.relative(CORPUS_ROOT, f).split(path.sep)[0]
    const rel = path.relative(CORPUS_ROOT, f)
    for (const r of res.relationships ?? []) {
      const t = String(r.type)
      const s = (perType[t] ??= { rows: 0, conf: {}, at1: 0, ge90: 0, lt90: 0, lt70: 0, absent: 0, evidence: {}, floorSamples: [], onePointOhWithHeuristicEvidence: 0 })
      s.rows++
      const has = typeof r.confidence === "number"
      const key = has ? String(r.confidence) : "ABSENT"
      s.conf[key] = (s.conf[key] ?? 0) + 1
      const ev = String((r.metadata ?? {}).evidenceClass ?? "(none)")
      s.evidence[ev] = (s.evidence[ev] ?? 0) + 1
      if (!has) { s.absent++; continue }
      const c = r.confidence as number
      if (c === 1) s.at1++
      if (c >= 0.9) s.ge90++
      if (c < 0.9) s.lt90++
      if (c < 0.7) {
        s.lt70++
        if (s.floorSamples.length < 12)
          s.floorSamples.push(`${rel}:${r.line_number ?? "?"} ${String(r.source)} -> ${String(r.target)} conf=${c} ev=${ev}`)
      }
      // A 1.0 row whose OWN metadata says the row was inferred is the failure mode
      // the honesty contract is written against: the number claims certainty and the
      // class says guess. Count it rather than argue about it.
      if (c === 1 && (ev === "inferred" || ev === "usage_contextual")) s.onePointOhWithHeuristicEvidence++
    }
    void relRepo
  }

  const tot: TypeStat = { rows: 0, conf: {}, at1: 0, ge90: 0, lt90: 0, lt70: 0, absent: 0, evidence: {}, floorSamples: [], onePointOhWithHeuristicEvidence: 0 }
  for (const s of Object.values(perType)) {
    tot.rows += s.rows
    for (const [k, v] of Object.entries(s.conf)) tot.conf[k] = (tot.conf[k] ?? 0) + v
    tot.at1 += s.at1; tot.ge90 += s.ge90; tot.lt90 += s.lt90; tot.lt70 += s.lt70; tot.absent += s.absent
    tot.onePointOhWithHeuristicEvidence += s.onePointOhWithHeuristicEvidence
    for (const [k, v] of Object.entries(s.evidence)) tot.evidence[k] = (tot.evidence[k] ?? 0) + v
  }

  const out = {
    instrument: "script/m14/vue3-confidence-census.ts",
    generatedAt: new Date().toISOString(),
    query: "git-tracked *.vue under BB_CORPUS_ROOT (<=512KB, detected vue) -> parseFile() -> histogram confidence per String(r.type)",
    population: { corpusRoot: CORPUS_ROOT, repos, files: files.length, overCap, parsed, failed },
    overall: tot,
    perType: Object.fromEntries(Object.entries(perType).sort((a, b) => b[1].rows - a[1].rows)),
  }
  writeFileSync(OUT, JSON.stringify(out, null, 2))

  const W = (s: any, n: number) => String(s).padEnd(n)
  process.stdout.write(`files=${files.length} rows=${tot.rows} absent=${tot.absent}\n`)
  process.stdout.write(W("type", 14) + W("rows", 8) + W("1.0", 8) + W(">=0.9", 8) + W("<0.9", 8) + W("<0.7", 8) + W("%@1.0", 8) + W("%>=0.9", 8) + W("%<0.7", 8) + "1.0-but-heuristic-evidence\n")
  for (const [t, s] of Object.entries(perType).sort((a, b) => b[1].rows - a[1].rows)) {
    const p = (x: number) => s.rows ? ((100 * x) / s.rows).toFixed(1) : "-"
    process.stdout.write(W(t, 14) + W(s.rows, 8) + W(s.at1, 8) + W(s.ge90, 8) + W(s.lt90, 8) + W(s.lt70, 8) + W(p(s.at1), 8) + W(p(s.ge90), 8) + W(p(s.lt70), 8) + String(s.onePointOhWithHeuristicEvidence) + "\n")
  }
  process.stdout.write(`\nconf tokens: ${JSON.stringify(tot.conf)}\n`)
  process.stdout.write(`overall %@1.0=${(100 * tot.at1 / tot.rows).toFixed(1)} %>=0.9=${(100 * tot.ge90 / tot.rows).toFixed(1)} %<0.9=${(100 * tot.lt90 / tot.rows).toFixed(1)} %<0.7=${(100 * tot.lt70 / tot.rows).toFixed(2)}\n`)
}

main().catch((e) => { console.error(e); process.exit(1) })
