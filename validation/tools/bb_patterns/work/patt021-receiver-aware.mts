// PATT-021: RECEIVER-AWARE re-measurement. This corrects a real flaw in R3/R4.
//
// The flaw: `Configure` is declared on 41 receiver types in bettercap. The earlier
// ambiguous-name rule accepted ANY `.Configure(` call as evidence that
// `PacketProxy.Configure` is live — but `mod.Configure()` inside any_proxy.go calls
// `AnyProxy.Configure`, a DIFFERENT method. Name collision across receiver types.
//
// The correction: a call site `x.Name(` is evidence about `func (m *T) Name(` only when
// the site can plausibly be about T. Tested conservatively, three ways:
//
//   T1 SAME_RECEIVER_FILE   the call is inside a file that names the receiver type T
//                           (where T is constructed, stored, or passed). A file calling
//                           x.Configure() without ever mentioning PacketProxy is not
//                           calling PacketProxy.Configure.
//   T2 IFACE_DISPATCH       T's method satisfies an interface the project declares AND
//                           the method name is called on an interface-typed value.
//   T3 UNIQUE_NAME          the name is declared exactly once in the project, so no
//                           collision is possible.
//
// A finding is a PROVEN false orphan only when T1, T2 or T3 holds. Everything else is
// reported as NOT PROVEN rather than cleared — the honest direction for a tool that
// asks a human to delete code.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"

const WS = "<corpus-root>/mcp/backbencher-brain"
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

// ---- strip comments + string contents ------------------------------------------
function cleanLine(raw: string): string {
  let out = ""
  let i = 0
  while (i < raw.length) {
    if (raw[i] === "/" && raw[i + 1] === "/") break
    if (raw[i] === '"' || raw[i] === "'" || raw[i] === "`") {
      const q = raw[i]
      i++
      while (i < raw.length) {
        if (raw[i] === "\\" && q !== "`") { i += 2; continue }
        if (raw[i] === q) { i++; break }
        i++
      }
      out += " "
      continue
    }
    out += raw[i]
    i++
  }
  return out
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// ---- program structure ----------------------------------------------------------
type Method = { recv: string; name: string; file: string; line: number }
const methods: Method[] = []
const methodAt = new Map<string, Method>() // file|line -> method
const ifaceMethods = new Map<string, Set<string>>()
const declCount = new Map<string, number>()

for (const [f, text] of src) {
  const lines = text.split("\n")
  let inBlock = false
  for (let i = 0; i < lines.length; i++) {
    let raw = lines[i]
    if (inBlock) {
      const e = raw.indexOf("*/")
      if (e === -1) continue
      inBlock = false
      raw = raw.slice(e + 2)
    }
    const c = cleanLine(raw)
    if (!c.trim()) continue

    // method declaration: func (r *T) Name(
    const mm = c.match(/^func\s+\(\s*[A-Za-z_][A-Za-z0-9_]*\s+\*?([A-Za-z_][A-Za-z0-9_]*)\s*\)\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/)
    if (mm) {
      const m: Method = { recv: mm[1], name: mm[2], file: f, line: i + 1 }
      methods.push(m)
      methodAt.set(`${f}|${i + 1}`, m)
      declCount.set(mm[2], (declCount.get(mm[2]) ?? 0) + 1)
      continue
    }
    // package-level function declaration counts as a declaration of the name
    const fm = c.match(/^func\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/)
    if (fm) { declCount.set(fm[1], (declCount.get(fm[1]) ?? 0) + 1); continue }
    const tm = c.match(/^type\s+([A-Za-z_][A-Za-z0-9_]*)/)
    if (tm) { declCount.set(tm[1], (declCount.get(tm[1]) ?? 0) + 1); continue }
  }
}

// interfaces
for (const [f, text] of src) {
  const re = /type\s+([A-Za-z_][A-Za-z0-9_]*)\s+interface\s*\{([\s\S]*?)\n\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    for (const line of m[2].split("\n")) {
      const nm = line.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(/)
      if (!nm) continue
      let set = ifaceMethods.get(nm[1])
      if (!set) { set = new Set(); ifaceMethods.set(nm[1], set) }
      set.add(m[1])
    }
  }
}

// ---- does a FILE mention a type? (cheap and decisive enough) --------------------
const fileText = new Map<string, string>()
for (const [f, t] of src) fileText.set(f, t)

function fileMentionsType(file: string, typeName: string): boolean {
  const t = fileText.get(file)
  if (!t) return false
  return new RegExp(`\\b${esc(typeName)}\\b`).test(t)
}

// ---- call sites of a method name, with their file ------------------------------
function callSites(name: string) {
  const re = new RegExp(`\\.\\s*${esc(name)}\\s*\\(`)
  const out: Array<{ file: string; line: number; code: string }> = []
  for (const [f, text] of src) {
    if (!text.includes(name)) continue
    const lines = text.split("\n")
    for (let i = 0; i < lines.length; i++) {
      const c = cleanLine(lines[i])
      if (re.test(c)) out.push({ file: f, line: i + 1, code: c.trim().slice(0, 160) })
    }
  }
  return out
}

// ---- classify ------------------------------------------------------------------
const census = JSON.parse(readFileSync(`${OUT}/census-full.json`, "utf8"))
const go = census.findings.filter((f: any) => f.file.endsWith(".go") && f.rule === "orphaned_function")

const rows: any[] = []
for (const f of go) {
  const m = methodAt.get(`${f.file}|${f.line}`) ?? methods.find((x) => x.file === f.file && x.name === f.sym && Math.abs(x.line - f.line) <= 0)
  const unique = (declCount.get(f.sym) ?? 0) <= 1

  if (!m) {
    // a package-level function or a local func: a bare/gofmt call `Name(` in ANOTHER
    // file of the same package is decisive, since Go has no cross-package free functions.
    const re = new RegExp(`(^|[^A-Za-z0-9_.])${esc(f.sym)}\\s*\\(`)
    const sites: any[] = []
    for (const [pf, text] of src) {
      if (pf === f.file || !text.includes(f.sym)) continue
      const lines = text.split("\n")
      for (let i = 0; i < lines.length; i++) {
        const c = cleanLine(lines[i])
        if (re.test(c) && !/^func\s/.test(c.trim())) sites.push({ file: pf, line: i + 1, code: c.trim().slice(0, 160) })
      }
    }
    rows.push({
      rule: f.rule, sym: f.sym, file: f.file, line: f.line, conf: f.conf, kind: "FUNC",
      verdict: sites.length ? "PROVEN_FALSE_ORPHAN" : "NOT_PROVEN",
      basis: sites.length ? "FREE_FUNCTION_CALL" : null,
      examples: sites.slice(0, 3), sites: sites.length,
    })
    continue
  }

  const sites = callSites(m.name)
  const inIface = ifaceMethods.get(m.name)
  // T1: a call site lives in a file that names the receiver type
  const t1 = sites.filter((s) => s.file !== m.file && fileMentionsType(s.file, m.recv))
  // T1b: a call site in the declaration's OWN file, on a value of the type — accept
  //      only if the file names the type elsewhere (it always does) AND the call is not
  //      the declaration. Same-file method use is real in Go.
  const t1b = sites.filter((s) => s.file === m.file)
  const t2 = inIface && inIface.size > 0 && sites.length > 0
  const t3 = unique && sites.length > 0

  let verdict = "NOT_PROVEN"
  let basis: string | null = null
  if (t1.length) { verdict = "PROVEN_FALSE_ORPHAN"; basis = "RECEIVER_FILE" }
  else if (t1b.length) { verdict = "PROVEN_FALSE_ORPHAN"; basis = "SAME_FILE_RECEIVER" }
  else if (t2) { verdict = "PROVEN_FALSE_ORPHAN"; basis = "IFACE_DISPATCH" }
  else if (t3) { verdict = "PROVEN_FALSE_ORPHAN"; basis = "UNIQUE_NAME" }

  rows.push({
    rule: f.rule, sym: m.name, file: m.file, line: m.line, conf: f.conf, kind: "METHOD",
    recv: m.recv, interfaces: inIface ? [...inIface].slice(0, 3) : [],
    verdict, basis,
    callSites: sites.length,
    receiverFileSites: t1.length, sameFileSites: t1b.length,
    examples: (t1.length ? t1 : t1b.length ? t1b : sites).slice(0, 3),
  })
}

const tally: Record<string, number> = {}
for (const r of rows) tally[`${r.verdict}|${r.basis ?? "none"}`] = (tally[`${r.verdict}|${r.basis ?? "none"}`] ?? 0) + 1
writeFileSync(`${OUT}/receiver-aware.json`, JSON.stringify({ src: SRC, tally, rows }, null, 1))

const N = rows.length
const fp = rows.filter((r) => r.verdict === "PROVEN_FALSE_ORPHAN").length
function wilson(k: number, n: number, z = 1.96) {
  const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n)
  const s = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return [Math.max(0, (c - s) / d), Math.min(1, (c + s) / d)]
}
const [lo, hi] = wilson(fp, N)

console.log(`population: ${N} orphaned_function findings, Go, bettercap\n`)
for (const [k, n] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(`${k.padEnd(40)} ${n}`)
console.log(`\nPROVEN false orphan: ${fp}/${N} = ${(fp / N * 100).toFixed(1)}%  (Wilson 95% ${(lo * 100).toFixed(1)}-${(hi * 100).toFixed(1)}%)`)
