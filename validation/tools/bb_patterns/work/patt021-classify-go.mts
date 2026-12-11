// PATT-021: classify EVERY go orphan finding in the census against source.
//
// Whole population, not a sample: 618 go findings, so the headline has no sampling
// error. A hand-audited subsample then measures the ORACLE's own error, which is the
// only uncertainty that remains.
//
// A finding is a FALSE ORPHAN when a real, non-declaration, non-comment occurrence of
// the symbol exists. String-literal contents are stripped: in Go a name inside
// "..."/`...` is not a use.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"

const WS = "<corpus-root>/mcp/backbencher-brain"
const CENSUS = `${WS}/validation/tools/bb_patterns/work/patt021/census-full.json`
const OUT = `${WS}/validation/tools/bb_patterns/work/patt021`
const SRC = process.argv[2] ?? "<corpus-root>/bettercap"

// ---- load every .go file once ---------------------------------------------------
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
const files = walk(SRC)
const src = new Map<string, string>()
for (const f of files) src.set(relative(SRC, f).split("\\").join("/"), readFileSync(f, "utf8"))
console.error(`loaded ${src.size} .go files from ${SRC}`)

// ---- line-preserving comment strip (string-literal aware) ------------------------
function codeLines(text: string): Array<{ line: number; code: string }> {
  const out: Array<{ line: number; code: string }> = []
  let inBlock = false
  const lines = text.split("\n")
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    let code = ""
    let j = 0
    let inStr = 0
    while (j < raw.length) {
      const ch = raw[j]
      if (inBlock) {
        if (ch === "*" && raw[j + 1] === "/") { inBlock = false; j += 2 } else j++
        continue
      }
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

// Strip string-literal CONTENTS: a name inside a literal is not a Go use.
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
  if (new RegExp(`^func\\s+(?:\\([^)]*\\)\\s*)?${n}\\s*[\\[(<]`).test(c)) return true
  if (new RegExp(`^type\\s+${n}\\b`).test(c)) return true
  if (new RegExp(`^(?:var|const)\\s+${n}\\b`).test(c)) return true
  if (new RegExp(`^${n}\\s*[,=]`).test(c)) return true
  return false
}

// ---- inverted identifier index over the CLEANED code of every go file ------------
// built once, so classification is O(findings) not O(findings * files)
const index = new Map<string, Array<{ file: string; line: number; code: string }>>()
const lineIndex = new Map<string, Array<{ line: number; bare: string; raw: string }>>()
const identRe = /[A-Za-z_][A-Za-z0-9_]*/g
for (const [f, text] of src) {
  const lines = codeLines(text)
  const packed: Array<{ line: number; bare: string; raw: string }> = []
  for (const { line, code } of lines) {
    const bare = stripStrings(code)
    packed.push({ line, bare, raw: code })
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
  lineIndex.set(f, packed)
}
console.error(`indexed ${index.size} distinct identifiers`)

function packageOf(file: string): string {
  const lines = src.get(file)?.split("\n") ?? []
  for (const l of lines.slice(0, 40)) {
    const m = l.match(/^package\s+([A-Za-z_][A-Za-z0-9_]*)/)
    if (m) return m[1]
  }
  return "?"
}

function usesOf(name: string, declFile: string, declLine: number) {
  const out: Array<{ file: string; line: number; code: string }> = []
  for (const h of index.get(name) ?? []) {
    if (h.file === declFile && h.line === declLine) continue
    if (isDeclarationLine(h.code, name)) continue
    out.push(h)
  }
  return out
}

const census = JSON.parse(readFileSync(CENSUS, "utf8"))
const go = census.findings.filter((f: any) => f.file.endsWith(".go"))
console.error(`go findings: ${go.length}`)

const rows: any[] = []
for (const f of go) {
  if (f.rule === "orphaned_file") {
    const text = src.get(f.file) ?? ""
    const pkg = packageOf(f.file)
    const test = f.file.endsWith("_test.go")
    const decls = [...text.matchAll(/^func\s+(?:\([^)]*\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*[\[(]/gm)].map((m) => m[1])
    const typeDecls = [...text.matchAll(/^type\s+([A-Za-z_][A-Za-z0-9_]*)/gm)].map((m) => m[1])
    const names = [...new Set([...decls, ...typeDecls])].filter((n) => n !== "init" && n !== "main")
    const usedBy: any[] = []
    for (const n of names) {
      for (const s of usesOf(n, f.file, -1)) {
        if (s.file !== f.file && packageOf(s.file) === pkg) usedBy.push({ sym: n, ...s })
      }
    }
    rows.push({
      rule: f.rule, file: f.file, sym: null, line: 1, conf: f.conf, pkg, test,
      declCount: names.length,
      verdict: pkg === "main" ? "ENTRYPOINT_PKG" : usedBy.length ? "USED_CROSS_FILE" : "DEAD",
      same: 0, cross: usedBy.length, examples: usedBy.slice(0, 3),
    })
    continue
  }
  const sites = usesOf(f.sym, f.file, f.line)
  const same = sites.filter((s) => s.file === f.file)
  const cross = sites.filter((s) => s.file !== f.file)
  rows.push({
    rule: f.rule, file: f.file, sym: f.sym, line: f.line, conf: f.conf,
    pkg: packageOf(f.file),
    verdict: sites.length === 0 ? "DEAD" : same.length && !cross.length ? "USED_SAME_FILE" : "USED_CROSS_FILE",
    same: same.length, cross: cross.length,
    examples: [...same, ...cross].slice(0, 3),
  })
}

const tally: Record<string, number> = {}
for (const r of rows) tally[`${r.rule}:${r.verdict}`] = (tally[`${r.rule}:${r.verdict}`] ?? 0) + 1
writeFileSync(`${OUT}/classify-go.json`, JSON.stringify({ src: SRC, goFiles: src.size, tally, rows }, null, 1))
console.log("tally:", JSON.stringify(tally, null, 1))

const fn = rows.filter((r) => r.rule === "orphaned_function")
const fl = rows.filter((r) => r.rule === "orphaned_file")
const fnUsed = fn.filter((r) => r.verdict !== "DEAD").length
const flEntry = fl.filter((r) => r.verdict === "ENTRYPOINT_PKG")
const flUsed = fl.filter((r) => r.verdict === "USED_CROSS_FILE").length
console.log(`\norphaned_function: ${fnUsed}/${fn.length} have a real use -> false-orphan ${(fnUsed / fn.length * 100).toFixed(1)}%`)
console.log(`  of those, same-file-only (the PATT-021 mechanism): ${fn.filter((r) => r.verdict === "USED_SAME_FILE").length}`)
console.log(`orphaned_file: ${flUsed}/${fl.length} used by own package (+${flEntry.length} package main) -> ${(flUsed / fl.length * 100).toFixed(1)}%`)
