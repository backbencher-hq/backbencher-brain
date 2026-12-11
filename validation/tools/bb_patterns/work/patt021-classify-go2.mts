// PATT-021: refine the whole-population classifier into DECISIVE vs AMBIGUOUS evidence.
//
// The first pass cleared a symbol on any identifier-shaped mention. That over-clears in
// two ways this pass removes:
//
//  1. NAME COLLISION. `Configure` is declared on many modules; `mod.Configure()` may
//     target a different declaration. A mention is decisive ONLY when the name is
//     declared exactly once in the project (the engine's own ambiguity rule).
//  2. LOCAL BINDING SHADOW. A lowercase name matched by `x := e.Data.(...)` may be a
//     local variable, not a call to this function. For an ambiguous name we therefore
//     require something call/type-shaped: `name(`, `name.`, `.name(`, `&name`,
//     `name[`, `new name`, a composite literal, or an assignment to a typed field.
//
// Output is three bands, so the reported rate never depends on one lenient rule:
//   PROVEN_USED  - name unique in project, any real mention  -> false orphan, certain
//   LIKELY_USED  - name ambiguous, but a call/type-shaped mention exists
//   NO_EVIDENCE  - nothing found                             -> consistent with DEAD
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"

const WS = "<corpus-root>/mcp/backbencher-brain"
const CENSUS = `${WS}/validation/tools/bb_patterns/work/patt021/census-full.json`
const OUT = `${WS}/validation/tools/bb_patterns/work/patt021`
const SRC = process.argv[2] ?? "<corpus-root>/bettercap"

function walk(dir: string, acc: string[] = []): string[] {
  let entries: string[]
  try { entries = readdirSync(dir) } catch { return acc }
  for (const name of entries) {
    if (name === ".git") continue
    const p = join(dir, name)
    let st: any
    try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, acc)
    else if (name.endsWith(".go")) acc.push(p)
  }
  return acc
}
const src = new Map<string, string>()
for (const f of walk(SRC)) src.set(relative(SRC, f).split("\\").join("/"), readFileSync(f, "utf8"))

function codeLines(text: string) {
  const out: Array<{ line: number; code: string }> = []
  let inBlock = false
  for (const [i, raw] of text.split("\n").entries()) {
    let code = ""
    let j = 0
    let inStr = 0
    while (j < raw.length) {
      const ch = raw[j]
      if (inBlock) { if (ch === "*" && raw[j + 1] === "/") { inBlock = false; j += 2 } else j++; continue }
      if (inStr) {
        code += ch
        if (ch === "\\" && inStr !== 96) { code += raw[j + 1] ?? ""; j += 2; continue }
        if (ch.charCodeAt(0) === inStr) inStr = 0
        j++
        continue
      }
      if (ch === "/" && raw[j + 1] === "/") break
      if (ch === "/" && raw[j + 1] === "*") { inBlock = true; j += 2; continue }
      const c = ch.charCodeAt(0)
      if (c === 34 || c === 39 || c === 96) { inStr = c; code += ch; j++; continue }
      code += ch
      j++
    }
    out.push({ line: i + 1, code })
  }
  return out
}
function stripStrings(code: string): string {
  let out = ""
  let i = 0
  while (i < code.length) {
    const ch = code[i]
    if (ch === '"' || ch === "'" || ch === "`") {
      const q = ch
      i++
      while (i < code.length) {
        if (code[i] === "\\" && q !== "`") { i += 2; continue }
        if (code[i] === q) { i++; break }
        i++
      }
      out += " "
      continue
    }
    out += ch
    i++
  }
  return out
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
function isDeclarationLine(code: string, name: string): boolean {
  const c = code.trim()
  const n = esc(name)
  return new RegExp(`^func\\s+(?:\\([^)]*\\)\\s*)?${n}\\s*[\\[(<]`).test(c)
    || new RegExp(`^type\\s+${n}\\b`).test(c)
    || new RegExp(`^(?:var|const)\\s+${n}\\b`).test(c)
    || new RegExp(`^${n}\\s*[,=]`).test(c)
}
// A mention that actually CALLS, TYPES, or TAKES the thing — the shapes a real
// consumer produces. A bare identifier in an unrelated expression is excluded.
function isConsumerShape(code: string, name: string): boolean {
  const n = esc(name)
  const c = code
  const shapes = [
    `\\b${n}\\s*\\(`,        // call:  name(
    `\\.\\s*${n}\\s*\\(`,    // method: x.name(
    `&\\s*${n}\\b`,          // address-of: &name
    `\\b${n}\\s*\\[`,        // index/generic: name[...]
    `\\bnew\\s+${n}\\b`,     // new name
    `\\b${n}\\s*\\{`,        // composite literal: name{
    `\\b${n}\\b\\s*[,)]`,    // argument position: f(name) / f(a, name)
  ]
  return shapes.some((s) => new RegExp(s).test(c))
}

// ---- identifier index + declaration census --------------------------------------
const index = new Map<string, Array<{ file: string; line: number; code: string }>>()
const declCount = new Map<string, number>()
const identRe = /[A-Za-z_][A-Za-z0-9_]*/g
for (const [f, text] of src) {
  for (const { line, code } of codeLines(text)) {
    const bare = stripStrings(code)
    if (!bare) continue
    identRe.lastIndex = 0
    let m: RegExpExecArray | null
    const seen = new Set<string>()
    while ((m = identRe.exec(bare))) {
      const n = m[0]
      if (seen.has(n)) continue
      seen.add(n)
      let arr = index.get(n)
      if (!arr) { arr = []; index.set(n, arr) }
      arr.push({ file: f, line, code: bare.trim() })
    }
  }
}
// declaration census: how many times is each name DECLARED in the project
for (const [name, hits] of index) {
  let d = 0
  for (const h of hits) if (isDeclarationLine(h.code, name)) d++
  if (d) declCount.set(name, d)
}

function packageOf(file: string): string {
  for (const l of (src.get(file)?.split("\n") ?? []).slice(0, 40)) {
    const m = l.match(/^package\s+([A-Za-z_][A-Za-z0-9_]*)/)
    if (m) return m[1]
  }
  return "?"
}

const census = JSON.parse(readFileSync(CENSUS, "utf8"))
const go = census.findings.filter((f: any) => f.file.endsWith(".go"))

function classifySymbol(name: string, declFile: string, declLine: number) {
  const decls = declCount.get(name) ?? 1
  const unique = decls <= 1
  const all = (index.get(name) ?? []).filter((h) => !(h.file === declFile && h.line === declLine) && !isDeclarationLine(h.code, name))
  if (all.length === 0) return { band: "NO_EVIDENCE", decls, same: 0, cross: 0, examples: [] as any[] }
  if (unique) {
    // decisive: the name is declared once, so any real mention is a use
    const same = all.filter((h) => h.file === declFile).length
    const cross = all.filter((h) => h.file !== declFile).length
    return { band: "PROVEN_USED", decls, same, cross, examples: all.slice(0, 3) }
  }
  // ambiguous: require a consumer shape
  const shaped = all.filter((h) => isConsumerShape(h.code, name))
  if (shaped.length === 0) return { band: "NO_EVIDENCE", decls, same: 0, cross: 0, examples: [] as any[] }
  const same = shaped.filter((h) => h.file === declFile).length
  const cross = shaped.filter((h) => h.file !== declFile).length
  return { band: "LIKELY_USED", decls, same, cross, examples: shaped.slice(0, 3) }
}

const rows: any[] = []
for (const f of go) {
  if (f.rule === "orphaned_file") {
    const text = src.get(f.file) ?? ""
    const pkg = packageOf(f.file)
    const decls = [...text.matchAll(/^func\s+(?:\([^)]*\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*[\[(]/gm)].map((m) => m[1])
    const types = [...text.matchAll(/^type\s+([A-Za-z_][A-Za-z0-9_]*)/gm)].map((m) => m[1])
    const names = [...new Set([...decls, ...types])].filter((n) => n !== "init" && n !== "main")
    const used: any[] = []
    for (const n of names) {
      const c = classifySymbol(n, f.file, -1)
      if (c.band === "NO_EVIDENCE") continue
      const ex = c.examples.filter((e: any) => e.file !== f.file && packageOf(e.file) === pkg)
      if (ex.length) used.push({ sym: n, ...ex[0] })
    }
    rows.push({
      rule: f.rule, file: f.file, sym: null, line: 1, conf: f.conf, pkg,
      test: f.file.endsWith("_test.go"),
      band: pkg === "main" ? "ENTRYPOINT_PKG" : used.length ? "PROVEN_USED" : "NO_EVIDENCE",
      examples: used.slice(0, 3),
    })
    continue
  }
  const c = classifySymbol(f.sym, f.file, f.line)
  rows.push({ rule: f.rule, file: f.file, sym: f.sym, line: f.line, conf: f.conf, pkg: packageOf(f.file), ...c })
}

const tally: Record<string, number> = {}
for (const r of rows) tally[`${r.rule}:${r.band}`] = (tally[`${r.rule}:${r.band}`] ?? 0) + 1
writeFileSync(`${OUT}/classify-go2.json`, JSON.stringify({ src: SRC, goFiles: src.size, tally, rows }, null, 1))
console.log("tally:", JSON.stringify(tally, null, 3))

for (const rule of ["orphaned_function", "orphaned_file"]) {
  const set = rows.filter((r) => r.rule === rule)
  const proven = set.filter((r) => r.band === "PROVEN_USED").length
  const likely = set.filter((r) => r.band === "LIKELY_USED").length
  const entry = set.filter((r) => r.band === "ENTRYPOINT_PKG").length
  const n = set.length
  console.log(`\n${rule}  n=${n}`)
  console.log(`  PROVEN_USED  ${proven}  (${(proven / n * 100).toFixed(1)}%)`)
  console.log(`  LIKELY_USED  ${likely}  (${(likely / n * 100).toFixed(1)}%)`)
  if (entry) console.log(`  ENTRYPOINT   ${entry}`)
  console.log(`  NO_EVIDENCE  ${set.filter((r) => r.band === "NO_EVIDENCE").length}  (${(set.filter((r) => r.band === "NO_EVIDENCE").length / n * 100).toFixed(1)}%)`)
  console.log(`  => FALSE-ORPHAN RATE  proven ${(proven / n * 100).toFixed(1)}%  |  proven+likely ${((proven + likely) / n * 100).toFixed(1)}%`)
}
