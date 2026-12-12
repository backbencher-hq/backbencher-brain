// Real-corpus lead census for bb_security, driven through the SPEC ENGINE
// directly over a source tree — read-only, no index, no BB_DATA_DIR.
//
// WHY THIS SHAPE: the tool's answer reads STORED leads (`brain_security_flow`).
// A store that has never run the security derive phase answers "0 stored leads",
// which is a declared absence and cannot be hand-audited. This probe measures
// the same engine the pipeline calls, over real files, so a census can be taken
// and each lead checked against source.
//
// WHY FUNCTION-SCOPED BODIES: the pipeline hands the engine ONE SYMBOL BODY
// (`src/ast/pool-worker.ts` slices `range.startIndex..endIndex`). A fixed-size
// line window joins statements from adjacent functions and manufactures flows
// that no symbol contains — measured: a 120-line window over bettercap produced
// a `preprocess` read paired with a `LoadScript` read 16 lines apart in two
// different functions. This probe therefore slices the enclosing BRACE BLOCK
// around each sink candidate, which is the closest text-only analogue of a
// symbol body.
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"
import { specForLanguage } from "../../../../src/intelligence/security/rebuild/specs/index"

const ROOT = process.argv[2] ?? "<corpus-root>/bettercap"

const LANG_BY_EXT: Record<string, string> = {
  ".go": "go", ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript",
  ".ts": "typescript", ".tsx": "tsx", ".py": "python", ".rb": "ruby",
  ".sh": "bash", ".bash": "bash",
}

function walk(dir: string, out: string[]): void {
  let entries: string[]
  try { entries = readdirSync(dir) } catch { return }
  for (const name of entries) {
    if (name === ".git" || name === "node_modules" || name === "vendor") continue
    const full = path.join(dir, name)
    let st
    try { st = statSync(full) } catch { continue }
    if (st.isDirectory()) walk(full, out)
    else if (st.isFile()) out.push(full)
  }
}

/**
 * Slice the brace-balanced block that contains `lineIdx` (0-based), searching
 * outward from the nearest enclosing `{`. Returns the block text and its
 * 1-based start line. Falls back to a small window when braces do not balance
 * (bash/python/yaml-shaped files), which the engine handles as a whole body.
 */
function blockAround(lines: string[], lineIdx: number): { body: string; startLine: number } {
  let open = -1
  let depth = 0
  // Walk backwards to the enclosing opener.
  for (let i = lineIdx; i >= 0; i--) {
    const text = lines[i]!
    for (let c = text.length - 1; c >= 0; c--) {
      const ch = text[c]
      if (ch === "}") depth++
      else if (ch === "{") {
        if (depth === 0) { open = i; break }
        depth--
      }
    }
    if (open >= 0) break
  }
  if (open < 0) {
    const pad = 20
    const s = Math.max(0, lineIdx - pad)
    return { body: lines.slice(s, lineIdx + pad + 1).join("\n"), startLine: s + 1 }
  }
  // Walk forward from the opener to its matching close.
  let d = 0
  let close = lines.length - 1
  outer: for (let i = open; i < lines.length; i++) {
    const text = lines[i]!
    for (let c = 0; c < text.length; c++) {
      const ch = text[c]
      if (ch === "{") d++
      else if (ch === "}") {
        d--
        if (d === 0) { close = i; break outer }
      }
    }
  }
  // Include a preceding `func`/`function`/`def` line when directly above.
  let start = open
  if (open > 0 && /^\s*(async\s+)?(func|function|def|fn)\b/.test(lines[open - 1]!)) start = open - 1
  return { body: lines.slice(start, close + 1).join("\n"), startLine: start + 1 }
}

const SINK_HINT = /\b(?:exec|spawn|query|Raw|ReadFile|WriteFile|OpenFile|Open|Create|Remove|MkdirAll|HTML|Get|Post|NewRequest|Open|New|Sum|NewDecoder|redirect|location|eval|system|popen)\b/

const files: string[] = []
walk(ROOT, files)
const sourceFiles = files.filter((f) => LANG_BY_EXT[path.extname(f)])

const rows: any[] = []
const langCensus = new Map<string, { files: number; leads: number; tier: string }>()
let blocks = 0

for (const file of sourceFiles) {
  const lang = LANG_BY_EXT[path.extname(file)]!
  const spec = specForLanguage(lang) as any
  const entry = langCensus.get(lang) ?? { files: 0, leads: 0, tier: spec?.tier ?? "none" }
  entry.files++
  langCensus.set(lang, entry)
  let text: string
  try { text = readFileSync(file, "utf8") } catch { continue }
  if (text.length > 400_000) continue
  const rel = path.relative(ROOT, file)
  const lines = text.split("\n")

  for (let i = 0; i < lines.length; i++) {
    if (!SINK_HINT.test(lines[i]!)) continue
    const win = blockAround(lines, i)
    if (!win.body.trim()) continue
    blocks++
    let leads: any[]
    try {
      leads = analyzeSymbol({ language: lang, source: win.body, file: rel, symbolId: "", symbolLine: win.startLine }) as any[]
    } catch { continue }
    for (const lead of leads) {
      const ev = lead.evidence ?? {}
      rows.push({
        file: rel,
        language: lang,
        vulnerability: lead.vulnerability,
        rule: lead.ruleId ?? "",
        severity: lead.severity ?? "",
        blockStart: win.startLine,
        sourceLine: win.startLine + ((ev.source?.line ?? 1) - 1),
        sinkLine: win.startLine + ((ev.sink?.line ?? 1) - 1),
        sourceRule: ev.source?.ruleId ?? "",
        reach: (ev.reachPath ?? []).join(" -> ").slice(0, 300),
        argumentText: (ev.argumentText ?? "").replace(/\s+/g, " ").slice(0, 140),
      })
      entry.leads++
    }
  }
}

const uniq = new Map<string, any>()
for (const r of rows) uniq.set(`${r.file}:${r.rule}:${r.sinkLine}:${r.sourceLine}`, r)
const final = [...uniq.values()]

console.log(`CORPUS: ${ROOT}`)
console.log(`files walked: ${files.length}; source files: ${sourceFiles.length}; blocks analyzed: ${blocks}`)
console.log(`leads: ${final.length}`)
console.log("")
console.log("per language — files / leads / tier:")
for (const [lang, c] of [...langCensus.entries()].sort((a, b) => b[1].files - a[1].files)) {
  console.log(`  ${lang.padEnd(12)} ${String(c.files).padStart(5)} / ${String(c.leads).padStart(4)} / ${c.tier}`)
}
console.log("")
const byDir = new Map<string, number>()
for (const r of final) {
  const top = r.file.split("/")[0] ?? "."
  byDir.set(top, (byDir.get(top) ?? 0) + 1)
}
console.log("leads by top-level directory:")
for (const [d, n] of [...byDir.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${d.padEnd(24)} ${n}`)
console.log("")
console.log("per rule:")
const byRule = new Map<string, number>()
for (const r of final) byRule.set(r.rule, (byRule.get(r.rule) ?? 0) + 1)
for (const [rule, n] of [...byRule.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${rule.padEnd(40)} ${n}`)
console.log("")
for (const r of final) {
  console.log(`${r.file}:${r.sinkLine}  ${r.vulnerability}  [${r.rule}]`)
  console.log(`    source ${r.sourceRule} @${r.sourceLine} -> sink @${r.sinkLine}: ${r.argumentText}`)
  if (r.reach) console.log(`    reach: ${r.reach}`)
}
process.stdout.write("\nLEADS_JSON=" + JSON.stringify(final) + "\n")
