/**
 * VUE — IS THE CONFIDENCE BAND INFORMATIVE? (pass 3, item 2b).
 *
 * The honesty contract's test is not "how high is the number" but "does the number
 * SEPARATE the rows that bind from the rows that do not". A band issued uniformly to
 * every row of a type — good and bad alike — measures the family's habit, not the fact.
 *
 * THE MEASUREMENT. Build the DECLARED-NAME SET from the corpus itself (every symbol
 * `parseFile` publishes for the admitted population), then cross-tabulate each row's
 * confidence band against whether its TARGET is a name the corpus declares. If a type's
 * sub-band and its confident band bind at the same rate, the confidence carries no
 * information for that type and the band is a guess wearing a fact's number.
 *
 * The corpus-wide name set is the honest denominator for "names something this repo
 * declares" — a per-file test would call every cross-file import unresolved.
 *
 * CLI: npx tsx script/m14/vue3-band-informativeness.ts [--out f.json]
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
const OUT = argOf("--out") ?? "validation/m14/measurements/vue3-band-informativeness-2026-12-02.json"

function population() {
  const files: string[] = []
  const scriptFiles: string[] = []
  let overCap = 0
  for (const e of execFileSync("ls", ["-1", CORPUS_ROOT], { encoding: "utf8" }).split("\n")) {
    if (!e.trim()) continue
    const abs = path.join(CORPUS_ROOT, e)
    let st
    try { st = statSync(abs) } catch { continue }
    if (!st.isDirectory()) continue
    let out = ""
    try { out = execFileSync("git", ["-C", abs, "ls-files", "*.vue"], { encoding: "utf8" }) } catch { continue }
    let scriptOut = ""
    try { scriptOut = execFileSync("git", ["-C", abs, "ls-files", "*.ts", "*.tsx", "*.js", "*.jsx", "*.mjs", "*.cjs"], { encoding: "utf8" }) } catch { scriptOut = "" }
    scriptFiles.push(...scriptOut.split("\n").filter((x) => x.trim()).map((x) => path.join(abs, x)))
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
  return { files, scriptFiles, overCap }
}

const BANDS = ["<0.7", "0.7-<0.85", "0.85-<0.9", "0.9-<1.0", "=1.0", "ABSENT"] as const
type Band = (typeof BANDS)[number]
function bandOf(c: unknown): Band {
  if (typeof c !== "number") return "ABSENT"
  if (c < 0.7) return "<0.7"
  if (c < 0.85) return "0.7-<0.85"
  if (c < 0.9) return "0.85-<0.9"
  if (c < 1) return "0.9-<1.0"
  return "=1.0"
}

interface Cell { total: number; binds: number }

async function main() {
  const { files, scriptFiles, overCap } = population()

  // PASS 1 — every result, retained (1,155 files is small enough to hold).
  const results: Array<{ rel: string; res: any }> = []
  const declared = new Set<string>()
  let parsed = 0, failed = 0
  for (const f of files) {
    let res: any
    try { res = await parseFile(f, path.dirname(f), { projectRoot: path.dirname(f) }); parsed++ }
    catch { failed++; continue }
    results.push({ rel: path.relative(CORPUS_ROOT, f), res })
    for (const s of res.symbols ?? []) {
      const n = String(s.name ?? "")
      if (n) declared.add(n)
      // A dotted member name counts by its LEAF for a leaf-targeted edge, and by its
      // own full spelling for a qualified target. Both are added; the test below tries
      // the whole target first, then the leaf.
    }
  }

  // THE DECLARED-NAME SET MUST INCLUDE THE SIBLING SCRIPT FILES. A contract target
  // is routinely declared in a `.ts` beside the SFC — `affix.vue` references
  // `AffixProps`, and `AffixProps` is an interface in `affix.ts` — so a `.vue`-only
  // denominator reports every one of those rows as unbound and manufactures an
  // inversion out of correct edges. (Measured: it did, and this fix removed it.)
  let scriptScanned = 0
  for (const sf of scriptFiles) {
    let st
    try { st = statSync(sf) } catch { continue }
    if (st.size > MAX_BYTES) continue
    const lang = detectLanguageFromPath(sf)
    if (lang !== "typescript" && lang !== "javascript" && lang !== "tsx") continue
    let res: any
    try { res = await parseFile(sf, path.dirname(sf), { projectRoot: path.dirname(sf) }); scriptScanned++ } catch { continue }
    for (const sy of res.symbols ?? []) { const n = String(sy.name ?? ""); if (n) declared.add(n) }
  }

  const binds = (target: string): boolean => {
    if (!target) return false
    if (declared.has(target)) return true
    // The delegate's binding spelling appends \u0000<kind>; the declared name is the head.
    if (target.includes("\u0000")) {
      const head = target.slice(0, target.indexOf("\u0000"))
      if (declared.has(head)) return true
    }
    // qualified / module-scoped spellings: module:item, Owner.member
    const colon = target.lastIndexOf(":")
    if (colon !== -1 && declared.has(target.slice(colon + 1))) return true
    const dot = target.lastIndexOf(".")
    if (dot !== -1 && declared.has(target.slice(dot + 1))) return true
    return false
  }

  const table: Record<string, Record<Band, Cell>> = {}
  const overall: Record<Band, Cell> = Object.fromEntries(BANDS.map((b) => [b, { total: 0, binds: 0 }])) as any
  const unbindSamples: Record<string, string[]> = {}

  for (const { rel, res } of results) {
    for (const r of res.relationships ?? []) {
      const t = String(r.type)
      const b = bandOf(r.confidence)
      const tg = String(r.target ?? "")
      const ok = binds(tg)
      const per = (table[t] ??= Object.fromEntries(BANDS.map((x) => [x, { total: 0, binds: 0 }])) as any)
      per[b].total++; overall[b].total++
      if (ok) { per[b].binds++; overall[b].binds++ }
      else if (t === "calls") {
        const arr = (unbindSamples[t] ??= [])
        if (arr.length < 20) arr.push(`${rel}:${r.line_number ?? "?"} ${String(r.source)} -> ${tg} conf=${r.confidence} ev=${(r.metadata ?? {}).evidenceClass ?? "-"}`)
      }
    }
  }

  const out = {
    instrument: "script/m14/vue3-band-informativeness.ts",
    generatedAt: new Date().toISOString(),
    query: "declared-name set = every symbol name parseFile publishes over the admitted population; a row BINDS if its target (or its leaf after ':' or '.') is in that set; cross-tabulated per type against the confidence band",
    population: { corpusRoot: CORPUS_ROOT, vueFiles: files.length, scriptFiles: scriptFiles.length, scriptScanned, overCap, parsed, failed, declaredNames: declared.size },
    bands: BANDS,
    overall,
    table,
    unbindSamples,
  }
  writeFileSync(OUT, JSON.stringify(out, null, 2))

  const W = (s: any, n: number) => String(s).padEnd(n)
  process.stdout.write(`vueFiles=${files.length} scriptFiles=${scriptFiles.length} scanned=${scriptScanned} declaredNames=${declared.size}\n`)
  const hdr = W("type", 14) + BANDS.map((b) => W(b, 20)).join("") + "\n"
  process.stdout.write(hdr)
  for (const t of Object.keys(table).sort((a, b) => {
    const ta = BANDS.reduce((s, x) => s + table[a][x].total, 0)
    const tb = BANDS.reduce((s, x) => s + table[b][x].total, 0)
    return tb - ta
  })) {
    let line = W(t, 14)
    for (const b of BANDS) {
      const c = table[t][b]
      line += W(c.total ? `${c.binds}/${c.total}=${((100 * c.binds) / c.total).toFixed(0)}%` : "0", 20)
    }
    process.stdout.write(line + "\n")
  }
  let line = W("OVERALL", 14)
  for (const b of BANDS) {
    const c = overall[b]
    line += W(c.total ? `${c.binds}/${c.total}=${((100 * c.binds) / c.total).toFixed(0)}%` : "0", 20)
  }
  process.stdout.write(line + "\n")
}

main().catch((e) => { console.error(e); process.exit(1) })
