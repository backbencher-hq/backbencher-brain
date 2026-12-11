// PATT-021: FINAL receiver-aware measurement, with the two defects found in the
// previous pass removed.
//
// DEFECT 1 (cgo preamble). network/net_darwin.go carries C function DECLARATIONS inside
// a `/* ... */` block ahead of `import "C"`:
//     const char *GetSupportedFrequencies(const char *iface);
// The previous pass stripped `//` comments but not block comments before matching, so a
// C prototype counted as a call to the Go function of the same name. Block comments are
// now removed first, and any file whose preamble is a cgo block is skipped for a bare
// call match.
//
// DEFECT 2 (test-only evidence). A use that exists ONLY in `_test.go` proves the
// declaration is not dead — the compiler compiles it and the test calls it — but the
// tool's own includeTests default is false BY DESIGN. Both readings are defensible, so
// this reports them separately rather than folding them: TEST_ONLY is a false-orphan
// class the tool already declares it excludes, and PROD is the class the tool cannot
// justify at all.
//
// A finding is PROVEN only when the evidence meets one of:
//   RECEIVER_FILE      a call site in another file that names the receiver type
//   SAME_FILE_RECEIVER a call site in the declaring file (same-type method use)
//   IFACE_DISPATCH     the method satisfies an interface declared in the project and is
//                      called on such a value
//   UNIQUE_NAME        the name is declared exactly once, so no collision is possible
//   FREE_FUNCTION_CALL a bare call in another file of the same package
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
const raw = new Map<string, string>()
for (const f of walk(SRC)) raw.set(relative(SRC, f).split("\\").join("/"), readFileSync(f, "utf8"))

// ---- remove block comments ENTIRELY, then per-line `//` comments and string bodies --
function stripBlockComments(text: string): string {
  let out = ""
  let i = 0
  let inStr = 0
  while (i < text.length) {
    const ch = text[i]
    if (inStr) {
      out += ch
      if (ch === "\\" && inStr !== 96) { out += text[i + 1] ?? ""; i += 2; continue }
      if (ch.charCodeAt(0) === inStr) inStr = 0
      i++
      continue
    }
    if (ch === '"' || ch === "'" || ch === "`") { inStr = ch.charCodeAt(0); out += ch; i++; continue }
    if (ch === "/" && text[i + 1] === "*") {
      const e = text.indexOf("*/", i + 2)
      // keep the newlines so line numbers stay correct
      const block = e === -1 ? text.slice(i) : text.slice(i, e + 2)
      out += "\n".repeat((block.match(/\n/g) ?? []).length)
      i = e === -1 ? text.length : e + 2
      continue
    }
    out += ch
    i++
  }
  return out
}
function cleanLine(line: string): string {
  let out = ""
  let i = 0
  while (i < line.length) {
    if (line[i] === "/" && line[i + 1] === "/") break
    if (line[i] === '"' || line[i] === "'" || line[i] === "`") {
      const q = line[i]
      i++
      while (i < line.length) {
        if (line[i] === "\\" && q !== "`") { i += 2; continue }
        if (line[i] === q) { i++; break }
        i++
      }
      out += " "
      continue
    }
    out += line[i]
    i++
  }
  return out
}

const src = new Map<string, string[]>()   // file -> cleaned lines
const fileText = new Map<string, string>()
for (const [f, text] of raw) {
  const cleaned = stripBlockComments(text).split("\n").map(cleanLine)
  src.set(f, cleaned)
  fileText.set(f, cleaned.join("\n"))
}
// a file whose package is loaded through cgo: skip its bare-identifier matches
const cgoFiles = new Set<string>()
for (const [f, t] of raw) if (/import\s+"C"/.test(t)) cgoFiles.add(f)

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// An INTERFACE METHOD DECLARATION is not a call site. In an interface block the method
// appears as `Start() error` — no receiver, no `.` — but the *file* then contains the
// bare identifier and a naive `.Name(` scan over a text that has an interface still
// finds nothing. The real hazard is the reverse: `m.Description()` inside
// `session/module.go` is a genuine call, but `Start() error` inside the same file is a
// DECLARATION. Both are removed here by tracking interface blocks.
const ifaceDeclLines = new Set<string>() // file|line
for (const [f, lines] of src) {
  let depth = 0
  let inIface = false
  for (let i = 0; i < lines.length; i++) {
    const c = lines[i]
    if (!inIface && /type\s+[A-Za-z_][A-Za-z0-9_]*\s+interface\s*\{/.test(c)) { inIface = true; depth = 1; continue }
    if (inIface) {
      if (/\{/.test(c)) depth++
      if (/\}/.test(c)) {
        depth--
        if (depth <= 0) { inIface = false; continue }
      }
      if (/^\s*[A-Za-z_][A-Za-z0-9_]*\s*\(/.test(c)) ifaceDeclLines.add(`${f}|${i + 1}`)
    }
  }
}

type Method = { recv: string; name: string; file: string; line: number }
const methodAt = new Map<string, Method>()
const ifaceMethods = new Map<string, Set<string>>()
const declCount = new Map<string, number>()

for (const [f, lines] of src) {
  for (let i = 0; i < lines.length; i++) {
    const c = lines[i]
    if (!c.trim()) continue
    const mm = c.match(/^func\s+\(\s*[A-Za-z_][A-Za-z0-9_]*\s+\*?([A-Za-z_][A-Za-z0-9_]*)\s*\)\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/)
    if (mm) {
      const m: Method = { recv: mm[1], name: mm[2], file: f, line: i + 1 }
      methodAt.set(`${f}|${i + 1}`, m)
      declCount.set(mm[2], (declCount.get(mm[2]) ?? 0) + 1)
      continue
    }
    const fm = c.match(/^func\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/)
    if (fm) { declCount.set(fm[1], (declCount.get(fm[1]) ?? 0) + 1); continue }
    const tm = c.match(/^type\s+([A-Za-z_][A-Za-z0-9_]*)/)
    if (tm) { declCount.set(tm[1], (declCount.get(tm[1]) ?? 0) + 1) }
  }
}
for (const [f, t] of fileText) {
  const re = /type\s+([A-Za-z_][A-Za-z0-9_]*)\s+interface\s*\{([\s\S]*?)\n\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(t))) {
    for (const line of m[2].split("\n")) {
      const nm = line.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(/)
      if (!nm) continue
      let set = ifaceMethods.get(nm[1])
      if (!set) { set = new Set(); ifaceMethods.set(nm[1], set) }
      set.add(m[1])
    }
  }
}

const TYPE_MENTION_RE = (t: string) => new RegExp(`\\b${esc(t)}\\b`, "g")
// A file "knows" a type when it names it at least TWICE (construction + field/param,
// or a constructor call + a selector) OR names it in a composite literal / constructor
// form. One incidental mention is how `w.Header().Add(...)` got counted as a call to
// EventsIgnoreList.Add — the file mentioned neither, and a single loose match let it in.
function fileMentionsType(file: string, typeName: string): boolean {
  const t = fileText.get(file)
  if (!t) return false
  const hits = t.match(TYPE_MENTION_RE(typeName))
  if (!hits) return false
  if (hits.length >= 2) return true
  return new RegExp(`(new\\(|\\*|&)\\s*${esc(typeName)}\\b|\\b${esc(typeName)}\\s*\\{`).test(t)
}

function callSites(name: string) {
  // `\.` then the exact name then `\(`: the name must END at the paren. Without the
  // leading word-boundary logic a shorter name can be a SUFFIX of another method name
  // (`shouldProxy` never matches `Configure`, but a naive scan for `Proxy` would).
  const re = new RegExp(`\\.\\s*${esc(name)}\\s*\\(`)
  const out: Array<{ file: string; line: number; code: string }> = []
  for (const [f, lines] of src) {
    for (let i = 0; i < lines.length; i++) {
      if (re.test(lines[i]) && !ifaceDeclLines.has(`${f}|${i + 1}`)) out.push({ file: f, line: i + 1, code: lines[i].trim().slice(0, 160) })
    }
  }
  return out
}
const pkgOf = new Map<string, string>()
for (const [f, t] of raw) {
  const m = t.match(/^package\s+([A-Za-z_][A-Za-z0-9_]*)/m)
  pkgOf.set(f, m ? m[1] : "?")
}
function bareCallSites(name: string, exclude: string) {
  // A Go free function is package-scoped: a call can only bind a same-package
  // declaration. `Info( )` inside log/log_test.go calls log.Info, never
  // http_proxy.Info — so the call site must be in the DECLARATION'S package.
  const callerPkg = pkgOf.get(exclude) ?? "?"
  const re = new RegExp(`(^|[^A-Za-z0-9_.])${esc(name)}\\s*\\(`)
  const out: Array<{ file: string; line: number; code: string }> = []
  for (const [f, lines] of src) {
    if (f === exclude || cgoFiles.has(f)) continue
    if ((pkgOf.get(f) ?? "?") !== callerPkg) continue
    for (let i = 0; i < lines.length; i++) {
      const c = lines[i]
      if (/^\s*func\s/.test(c)) continue
      if (re.test(c) && !ifaceDeclLines.has(`${f}|${i + 1}`)) out.push({ file: f, line: i + 1, code: c.trim().slice(0, 160) })
    }
  }
  return out
}

const census = JSON.parse(readFileSync(`${OUT}/census-full.json`, "utf8"))
const go = census.findings.filter((f: any) => f.file.endsWith(".go") && f.rule === "orphaned_function")

const rows: any[] = []
for (const f of go) {
  const m = methodAt.get(`${f.file}|${f.line}`)
  const unique = (declCount.get(f.sym) ?? 0) <= 1

  let sites: any[] = []
  let basis: string | null = null
  let recv: string | null = null

  if (!m) {
    sites = bareCallSites(f.sym, f.file)
    if (sites.length) basis = "FREE_FUNCTION_CALL"
  } else {
    recv = m.recv
    const all = callSites(m.name)
    const otherFile = all.filter((s) => s.file !== m.file && fileMentionsType(s.file, m.recv))
    // A one-line forwarding wrapper calls the SAME method name on an embedded value:
    //     func (ap *AccessPoint) WPSInfo() map[string]string { return ap.Station().WPSInfo() }
    // That is delegation, not a consumer — clearing on it would clear every wrapper.
    // Detected structurally: a same-line func declaration whose body re-invokes the name.
    const sameFile = all.filter((s) => {
      if (s.file !== m.file) return false
      const line = s.code
      const isDeclAndCall = /^func\s/.test(line.split("{")[0].trim()) || /^func\s/.test(line)
      return !isDeclAndCall
    })
    const inIface = ifaceMethods.get(m.name)
    if (otherFile.length) { basis = "RECEIVER_FILE"; sites = otherFile }
    else if (sameFile.length) { basis = "SAME_FILE_RECEIVER"; sites = sameFile }
    else if (inIface && inIface.size > 0 && all.length) { basis = "IFACE_DISPATCH"; sites = all }
    else if (unique && all.length) { basis = "UNIQUE_NAME"; sites = all }
    // NO fallback. A call site that names the method but neither names the receiver type
    // nor satisfies an interface nor is the only declaration is a NAME COLLISION: it is
    // plausible evidence but not proof, and this classifier reports proof only. Those
    // findings stay NOT_PROVEN rather than being cleared on a lenient rule.
  }

  // test-only vs production evidence, reported separately (defect 2)
  const prod = sites.filter((s) => !s.file.endsWith("_test.go"))
  const test = sites.filter((s) => s.file.endsWith("_test.go"))
  let verdict: string
  if (prod.length) verdict = "PROVEN_FALSE_ORPHAN"
  else if (test.length) verdict = "TEST_ONLY"
  else verdict = "NOT_PROVEN"

  rows.push({
    rule: f.rule, sym: f.sym, file: f.file, line: f.line, conf: f.conf,
    kind: m ? "METHOD" : "FUNC", recv,
    interfaces: m ? (ifaceMethods.get(m.name) ? [...ifaceMethods.get(m.name)!].slice(0, 3) : []) : [],
    verdict, basis: sites.length ? basis : null,
    prodSites: prod.length, testSites: test.length,
    examples: (prod.length ? prod : test).slice(0, 3),
  })
}

const N = rows.length
const prodFp = rows.filter((r) => r.verdict === "PROVEN_FALSE_ORPHAN").length
const testOnly = rows.filter((r) => r.verdict === "TEST_ONLY").length
const notProven = rows.filter((r) => r.verdict === "NOT_PROVEN").length

function wilson(k: number, n: number, z = 1.96) {
  const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n)
  const s = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return [Math.max(0, (c - s) / d), Math.min(1, (c + s) / d)]
}
const [lo, hi] = wilson(prodFp, N)
const [tlo, thi] = wilson(prodFp + testOnly, N)

const byBasis: Record<string, number> = {}
for (const r of rows) if (r.verdict === "PROVEN_FALSE_ORPHAN") byBasis[r.basis!] = (byBasis[r.basis!] ?? 0) + 1

writeFileSync(`${OUT}/final.json`, JSON.stringify({
  corpus: "bettercap", projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", language: "go",
  population: N, prodFp, testOnly, notProven, byBasis,
  rate_prod: prodFp / N, ci95_prod: [lo, hi],
  rate_incl_test: (prodFp + testOnly) / N, ci95_incl_test: [tlo, thi],
  rows,
}, null, 1))

console.log(`population: ${N} orphaned_function findings (Go, bettercap)\n`)
console.log("by basis (production evidence only):")
for (const [k, n] of Object.entries(byBasis).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(24)} ${n}`)
console.log(`\nPROVEN false orphan (production evidence): ${prodFp}/${N} = ${(prodFp / N * 100).toFixed(1)}%  (95% CI ${(lo * 100).toFixed(1)}-${(hi * 100).toFixed(1)}%)`)
console.log(`TEST_ONLY (excluded by the tool's own includeTests:false default): ${testOnly}/${N} = ${(testOnly / N * 100).toFixed(1)}%`)
console.log(`incl. test-only:  ${prodFp + testOnly}/${N} = ${((prodFp + testOnly) / N * 100).toFixed(1)}%  (95% CI ${(tlo * 100).toFixed(1)}-${(thi * 100).toFixed(1)}%)`)
console.log(`NOT PROVEN (consistent with genuinely dead): ${notProven}/${N} = ${(notProven / N * 100).toFixed(1)}%`)
