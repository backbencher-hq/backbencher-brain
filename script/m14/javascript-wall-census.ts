/**
 * JAVASCRIPT WALL CENSUS — the composition of the lane's unresolved member rows, by the analyzer's
 * OWN reason, at whole-population scale.
 *
 * WHY THIS EXISTS. The gate can print a reason per row (`metadata.bindReason`), but a per-type count is
 * not a diagnosis: "277,417 unresolved calls" says nothing about what to do next. This instrument walks
 * the admitted population with the production extractor and tallies every `calls`/`uses` row by the
 * reason it carries, so the wall is a table of named classes rather than one number.
 *
 * IT IS NOT A GATE. It re-derives nothing: the counts come from the analyzer's own metadata, and its
 * purpose is to keep the disposition of each class honest as the analyzer changes. A class whose count
 * moves without an explanation is the signal.
 *
 * Usage: bun run script/m14/javascript-wall-census.ts [--out <file>] [--stride N]
 * Corpus root: BB_CORPUS_ROOT (default: the fleet corpus).
 */
import * as fs from "fs"
import * as path from "path"
import { getParser } from "../../src/ast/engine"

const ROOT = process.env.BB_CORPUS_ROOT ?? path.join(process.env.HOME ?? "", "bb_tests/repositories")
const EXTS = [".js", ".mjs", ".cjs", ".jsx"]
const CAP = 1024 * 1024
const argOf = (name: string): string | null => {
  const i = process.argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (i < 0) return null
  const a = process.argv[i]!
  return a.includes("=") ? a.slice(a.indexOf("=") + 1) : process.argv[i + 1] ?? null
}
const OUT = argOf("out")
const STRIDE = Number(argOf("stride") ?? "0") || 0

function walk(dir: string, out: string[]): void {
  let entries: fs.Dirent[]
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of entries) {
    if (e.name === ".git" || e.name === "node_modules") continue
    const p = path.join(dir, e.name)
    let isDir = e.isDirectory()
    if (!isDir) { try { isDir = fs.statSync(p).isDirectory() } catch { isDir = false } }
    if (isDir) walk(p, out)
    else if (EXTS.some((x) => e.name.endsWith(x))) out.push(p)
  }
}

const all: string[] = []
walk(ROOT, all)
all.sort()
const files = STRIDE > 0 ? all.filter((_, i) => i % STRIDE === 0) : all

const { RealJavaScriptAnalyzer } = await import("../../src/ast/real-javascript-analyzer")
const parser = (await getParser("javascript")) as any

const tally: Record<string, number> = {}
const targets: Record<string, Record<string, number>> = {}
let parsed = 0
let failures = 0
let calls = 0
let uses = 0

for (const f of files) {
  let src: string
  try { src = fs.readFileSync(f, "utf8") } catch { continue }
  if (src.length > CAP) continue
  const tree: any = parser.parse(src)
  if (tree?.rootNode?.hasError) failures++
  parsed++
  let result: any
  try {
    result = new (RealJavaScriptAnalyzer as any)().analyze(tree.rootNode, src, path.basename(f))
  } catch {
    try { tree.delete?.() } catch {}
    continue
  }
  for (const rel of (result.relationships ?? [])) {
    const label = String(rel.type ?? "")
    if (label !== "calls" && label !== "uses") continue
    const md = (rel.metadata ?? {}) as Record<string, unknown>
    const reason = typeof md.bindReason === "string" ? String(md.bindReason) : "(none)"
    const key = `${label}|${reason}`
    tally[key] = (tally[key] ?? 0) + 1
    if (label === "calls") calls++
    else uses++
    const tgt = String(rel.targetName ?? rel.target ?? "")
    const bucket = (targets[key] ??= {})
    bucket[tgt] = (bucket[tgt] ?? 0) + 1
  }
  try { tree.delete?.() } catch {}
}

const rows = Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([key, count]) => {
  const bucket = targets[key] ?? {}
  const top = Object.entries(bucket).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, c]) => `${n} ${c}`)
  return { class: key, rows: count, topTargets: top }
})

const out = {
  lane: "javascript",
  corpusRoot: ROOT,
  population: all.length,
  filesMeasured: parsed,
  stride: STRIDE,
  parseFailures: failures,
  calls,
  uses,
  classes: rows,
  note: "every row is counted once, by the reason the ANALYZER wrote on it; `(none)` is a row that carries no reason and is the instrument's own worklist",
}

const text = JSON.stringify(out, null, 2)
if (OUT) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, text + "\n") }
console.log(text)
