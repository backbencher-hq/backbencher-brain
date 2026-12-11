// PATT-021: is a reported-dead Go METHOD actually live through INTERFACE DISPATCH?
//
// The ledger's row hypothesised "same-file use of private widgets" (a Dart observation).
// On a Go codebase the dominant shape is different and this script measures it:
//
//   Go calls through interfaces. `mod.Start()` where `mod` is a `session.Module`
//   carries an edge to the INTERFACE method, never to the concrete
//   `func (mod *HIDRecon) Start()`. bettercap's module system is exactly this: every
//   module implements `session.Module` and is invoked through it by the session loop.
//
// So a concrete method is LIVE when:
//   (a) an interface in the project declares that method name, AND
//   (b) the receiver type is fed into that interface somewhere (constructed and
//       registered/assigned), OR the interface value's method is called.
//
// The test is deliberately conservative: it requires BOTH (a) and (b) plus an actual
// call site of the method name, so it cannot clear a method just because the name is
// spelled somewhere.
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

const all = [...src.entries()].map(([f, t]) => ({ f, t })).join("")

// ---- (a) every interface method name declared in the project --------------------
const ifaceMethods = new Map<string, Set<string>>() // method -> interface names
const ifaceRe = /type\s+([A-Za-z_][A-Za-z0-9_]*)\s+interface\s*\{([\s\S]*?)\n\}/g
for (const [f, text] of src) {
  let m: RegExpExecArray | null
  ifaceRe.lastIndex = 0
  while ((m = ifaceRe.exec(text))) {
    const ifaceName = m[1]
    const body = m[2]
    for (const line of body.split("\n")) {
      const mm = line.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(/)
      if (!mm) continue
      const mn = mm[1]
      let set = ifaceMethods.get(mn)
      if (!set) { set = new Set(); ifaceMethods.set(mn, set) }
      set.add(ifaceName)
    }
  }
}

// ---- receiver types of every concrete method -----------------------------------
// func (mod *HIDRecon) Start()   ->  {recv:"HIDRecon", name:"Start", file, line}
const methods: Array<{ recv: string; name: string; file: string; line: number }> = []
const methRe = /^func\s+\(\s*([A-Za-z_][A-Za-z0-9_]*)\s+\*?([A-Za-z_][A-Za-z0-9_]*)\s*\)\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/gm
for (const [f, text] of src) {
  let m: RegExpExecArray | null
  methRe.lastIndex = 0
  while ((m = methRe.exec(text))) {
    const line = text.slice(0, m.index).split("\n").length
    methods.push({ recv: m[2], name: m[3], file: f, line })
  }
}

// ---- (b) is the receiver type fed into an interface value? ----------------------
// Registered into the session (`Register(x.NewT(...))`), or held in a typed field /
// slice / map whose element type is an interface. Measured as: the type appears
// anywhere as a value being passed, assigned or appended.
function typeIsFed(typeName: string): { fed: boolean; why: string } {
  const re = new RegExp(`\\b${typeName}\\b`)
  for (const [f, text] of src) {
    if (!re.test(text)) continue
    const lines = text.split("\n")
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]
      if (!re.test(l)) continue
      if (/^type\s+/.test(l.trim())) continue // the declaration itself
      // a constructor call, a registration, an assignment to a field/slice, an append
      if (/New[A-Za-z0-9_]*\s*\(/.test(l) || /Register\s*\(/.test(l) ||
          /\bappend\s*\(/.test(l) || /=\s*&?\s*[A-Za-z_][A-Za-z0-9_.]*\{/.test(l)) {
        return { fed: true, why: `${f}:${i + 1} ${l.trim().slice(0, 120)}` }
      }
    }
  }
  return { fed: false, why: "" }
}

// ---- method-name call sites ----------------------------------------------------
function callSitesOf(name: string): Array<{ file: string; line: number; code: string }> {
  const re = new RegExp(`\\.\\s*${name}\\s*\\(`)
  const out: Array<{ file: string; line: number; code: string }> = []
  for (const [f, text] of src) {
    if (!text.includes(name)) continue
    const lines = text.split("\n")
    for (let i = 0; i < lines.length; i++) {
      if (re.test(lines[i])) out.push({ file: f, line: i + 1, code: lines[i].trim().slice(0, 140) })
    }
  }
  return out
}

const census = JSON.parse(readFileSync(`${OUT}/census-full.json`, "utf8"))
const goFns = census.findings.filter((f: any) => f.file.endsWith(".go") && f.rule === "orphaned_function")

const rows: any[] = []
for (const f of goFns) {
  const m = methods.find((x) => x.file === f.file && x.name === f.sym && Math.abs(x.line - f.line) <= 1)
  if (!m) { rows.push({ ...f, kind: "FUNCTION_OR_LOCAL", verdict: "UNRESOLVED" }); continue }
  const inIface = ifaceMethods.get(m.name)
  const sites = callSitesOf(m.name)
  const fed = typeIsFed(m.recv)
  let verdict: string
  if (inIface && inIface.size > 0 && sites.length > 0 && fed.fed) verdict = "LIVE_VIA_INTERFACE"
  else if (inIface && inIface.size > 0 && sites.length > 0) verdict = "IFACE_NO_REGISTRATION_EVIDENCE"
  else if (sites.length > 0) verdict = "METHOD_CALLED"
  else verdict = "NO_CALL_SITE"
  rows.push({
    rule: f.rule, sym: f.sym, file: f.file, line: f.line, conf: f.conf,
    kind: "METHOD", recv: m.recv, interfaces: inIface ? [...inIface].slice(0, 4) : [],
    callSites: sites.length, fed: fed.fed, fedWhy: fed.why,
    verdict, examples: sites.slice(0, 2),
  })
}

const tally: Record<string, number> = {}
for (const r of rows) tally[r.verdict] = (tally[r.verdict] ?? 0) + 1
writeFileSync(`${OUT}/interface-audit.json`, JSON.stringify({ src: SRC, tally, rows }, null, 1))
console.log("n:", rows.length)
console.log(JSON.stringify(tally, null, 3))
const live = rows.filter((r) => r.verdict === "LIVE_VIA_INTERFACE").length
console.log(`\nLIVE via interface dispatch: ${live}/${rows.length} = ${(live / rows.length * 100).toFixed(1)}%`)
console.log(`Methods analysed: ${rows.filter((r) => r.kind === "METHOD").length}`)
console.log(`Plain functions/local funcs: ${rows.filter((r) => r.kind !== "METHOD").length}`)
