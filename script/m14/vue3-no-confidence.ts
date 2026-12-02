/**
 * VUE — THE ROWS WITH NO CONFIDENCE AT ALL (pass 3, item 1).
 *
 * Pass-1 measured 8 rows on a 120-file draw whose `confidence` is ABSENT (`"?"`).
 * Pass-2 counted 8 rows with NO confidence for vue and left the emission site untraced.
 *
 * This probe answers, with the query stated beside every count:
 *   - WHICH rows carry no `confidence` field (undefined) vs `null` vs a non-number;
 *   - for each, the relationship TYPE, the SOURCE FILE, and the emission PROVENANCE
 *     (`metadata.sfcDelegated` = emitted by the embedded-script delegate vs the SFC seam);
 *   - and it CENSUSES the whole admitted population so a zero is a measured zero.
 *
 * A row whose confidence is absent is not automatically a defect: a `contains` row
 * derived from the parse tree is a structural FACT and certainty is not in question.
 * So the probe also classifies each row by type against the lane's confidence model.
 *
 * CLI: npx tsx script/m14/vue3-no-confidence.ts [--limit-repos r1,r2] [--out f.json]
 */
import { execFileSync } from "node:child_process"
import { readFileSync, statSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../src/ast/pool-worker"
import { detectLanguageFromPath } from "../../src/ast/language-detection"

const CORPUS_ROOT = path.resolve(process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories")
const MAX_BYTES = 512 * 1024

function argOf(name: string): string | null {
  const i = process.argv.indexOf(name)
  return i !== -1 && i + 1 < process.argv.length ? process.argv[i + 1] : null
}
const OUT = argOf("--out") ?? "validation/m14/measurements/vue3-no-confidence-2026-12-02.json"
const LIMIT_REPOS = argOf("--limit-repos")?.split(",") ?? null

function admittedPopulation() {
  const files: string[] = []
  let overCap = 0
  const repos: string[] = []
  for (const e of execFileSync("ls", ["-1", CORPUS_ROOT], { encoding: "utf8" }).split("\n")) {
    if (!e.trim()) continue
    const abs = path.join(CORPUS_ROOT, e)
    let st
    try { st = statSync(abs) } catch { continue }
    if (!st.isDirectory()) continue
    if (LIMIT_REPOS && !LIMIT_REPOS.includes(e)) continue
    let out = ""
    try {
      out = execFileSync("git", ["-C", abs, "ls-files", "*.vue"], { encoding: "utf8" })
      repos.push(e)
    } catch { continue }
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

function confState(r: any): "absent" | "null" | "nonnumber" | "number" {
  if (!("confidence" in r) || r.confidence === undefined) return "absent"
  if (r.confidence === null) return "null"
  if (typeof r.confidence !== "number") return "nonnumber"
  return "number"
}

async function main() {
  const { files, repos, overCap } = admittedPopulation()
  const byType: Record<string, number> = {}
  const confHist: Record<string, number> = {}
  const offenders: any[] = []
  let rows = 0, parsed = 0, failed = 0, filesWithOffender = 0

  for (const [idx, f] of files.entries()) {
    let res: any
    try {
      res = await parseFile(f, path.dirname(f), { projectRoot: path.dirname(f) })
      parsed++
    } catch (err) {
      failed++
      continue
    }
    let fileHasOffender = false
    for (const r of res.relationships ?? []) {
      rows++
      const t = String(r.type)
      byType[t] = (byType[t] ?? 0) + 1
      const st = confState(r)
      confHist[st] = (confHist[st] ?? 0) + 1
      if (st !== "number" || !r.confidence) {
        const md = r.metadata ?? {}
        offenders.push({
          state: st,
          type: t,
          file: path.relative(CORPUS_ROOT, f),
          line: r.line_number ?? r.lineNumber ?? null,
          source: r.source,
          target: r.target,
          confidence: r.confidence === undefined ? "<undefined>" : r.confidence,
          sfcDelegated: !!md.sfcDelegated,
          evidenceClass: md.evidenceClass ?? null,
          isImport: !!md.isImport,
          metadataKeys: Object.keys(md).sort(),
          construct: r.construct_type ?? r.constructType ?? null,
          method: !!md.isMethodCall,
          keys: Object.keys(r).sort(),
        })
        if (!fileHasOffender) { fileHasOffender = true; filesWithOffender++ }
      }
    }
    if (idx % 200 === 0 && idx > 0) process.stderr.write(`  …${idx}/${files.length}\n`)
  }

  const out = {
    instrument: "script/m14/vue3-no-confidence.ts",
    generatedAt: new Date().toISOString(),
    query: "for every git-tracked *.vue under BB_CORPUS_ROOT (<=512KB, detected vue): parseFile(), then for each relationship read the own property `confidence`",
    population: { corpusRoot: CORPUS_ROOT, repos, files: files.length, overCap, parsed, failed },
    totals: { rows, filesWithOffender, offenders: offenders.length },
    confHist: Object.fromEntries(Object.entries(confHist).sort((a, b) => b[1] - a[1])),
    byType: Object.fromEntries(Object.entries(byType).sort((a, b) => b[1] - a[1])),
    offenders,
  }
  writeFileSync(OUT, JSON.stringify(out, null, 2))
  process.stdout.write(`files=${files.length} rows=${rows} offenders=${offenders.length} filesWithOffender=${filesWithOffender}\n`)
  process.stdout.write(`confHist ${JSON.stringify(out.confHist)}\n`)
  for (const o of offenders) process.stdout.write(`  ${o.state} ${o.type} ${o.file}:${o.line} ${o.source} -> ${o.target} sfcDelegated=${o.sfcDelegated} keys=${o.keys.join(",")}\n`)
}

main().catch((e) => { console.error(e); process.exit(1) })
