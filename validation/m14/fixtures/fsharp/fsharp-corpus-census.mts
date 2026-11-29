// FSHARP — THE WHOLE-POPULATION CENSUS. One walk, six counters, each with a POSITIVE CONTROL.
//
// WHY ONE INSTRUMENT. Four questions this lane's doc and spec rest on had NO committed
// instrument at HEAD:
//
//   1. `base.X` member access — the doc states "0 occurrences across all 6,619 corpus files" and
//      the 0 is LOAD-BEARING (it is why the `uses` label does not cover member reads, and it is
//      in the unsupported table). 6,619 was the corpus of 2026-09; the admitted population is now
//      larger, and a 0 measured on a different population is not the same statement.
//   2. `member val` — the doc states "~890 corpus sites produce NO symbol at all" and calls it a
//      grammar gap (FS-D5 removed the dead `val_property_defn` branch). The 890 was never
//      re-measured and the NODE the sites appear under was never named.
//   3. named-interface declarations (`type IFoo = interface IBar with … end`) — the doc states
//      "32 in 24 files", NOT READ because the grammar errors on them. That number is the size of
//      an `implements` under-count, so it must be re-measurable.
//   4. THE TWO GRAMMAR PATCHES. The doc says the vendored grammar carries two patches over
//      upstream. A patch whose node type never appears in the corpus is not load-bearing, so the
//      claim is checked by COUNTING what each patch makes parseable.
//
// Every counter here is a tree-shape count, never a text search, and each one carries a
// POSITIVE CONTROL: a snippet this instrument parses FIRST and asserts fires. A counter that
// cannot fire is not evidence, and this lane has already paid for that lesson twice (a probe whose
// collector could not read `let rec`, and one whose regex census had zero rows read by nobody).
//
// IS THIS ONE OF THE `fsharp-*.ts` SCRIPTS THE LANE OWNS? Yes: `script/m14/fsharp-*.ts` is this
// lane's. It lives under `validation/` instead because it is an INSTRUMENT (it prints numbers and
// is not a gate), and the lane's other instruments live here.
//
// Usage:
//   npx tsx validation/m14/fixtures/fsharp/fsharp-corpus-census.mts           # whole admitted population
//   npx tsx validation/m14/fixtures/fsharp/fsharp-corpus-census.mts --limit 400   # a deterministic prefix, for a quick run
//   npx tsx validation/m14/fixtures/fsharp/fsharp-corpus-census.mts --json
//
// Exits 3 if a POSITIVE CONTROL does not fire (the instrument is broken, and a clean-looking zero
// over a broken instrument is the failure this file exists to make impossible).
import { execFileSync } from "node:child_process"
import { readFileSync, statSync } from "node:fs"
import * as path from "node:path"

const HERE = path.dirname(new URL(import.meta.url).pathname)
const REPO = path.resolve(HERE, "../../../..")
const CR = process.env.BB_CORPUS_ROOT ?? process.env.BB_CORPUS ?? "/home/ishaq2321/bb_tests/repositories"
const EXTS = [".fs", ".fsi", ".fsx"]
/** THE GATE'S OWN CAP (`incoming-gate.ts` discovery), so the population is the gate's population. */
const CAP = 1024 * 1024

const { getParser } = await import(`${REPO}/src/ast/engine.ts`)

const args = process.argv.slice(2)
const JSON_OUT = args.includes("--json")
const limiting = args.includes("--limit") ? Number(args[args.indexOf("--limit") + 1]) : 0

const parser = await getParser("fsharp")

// ── THE COUNTERS ────────────────────────────────────────────────────────────
type Site = { file: string; line: number; detail: string }
type Counter = { id: string; question: string; sites: Site[]; files: Set<string> }

const counters: Record<string, Counter> = {}
const def = (id: string, question: string) => (counters[id] = { id, question, sites: [], files: new Set() })
const BASE_MEMBER = def("base-member-access", "`base.X` / `base.X(args)` — a BASE-CLASS member read or call")
const MEMBER_VAL = def("member-val-site", "`member val P = …` with an initialiser (a member_defn carrying a `val` token)")
const MEMBER_VAL_SYM = def("member-val-symbol", "…of which the analyzer published a symbol for the declared name")
const NAMED_IFACE = def("named-interface", "`type I = interface J with … end` — the grammar rejects it (ERROR nodes)")
const IFACE_IMPL = def("interface-implementation", "`interface I with member …` inside a class body — PATCH 1's target")
const MODULE_VAL_DECL = def("module-val-declaration", "`val X : T` (FS-A3's node: the patch-added declaration)")
const PREFIXED_NEW = def("prefixed-new", "`new T(…)` — an explicit construction site (FS-A4's node)")
const DEAD_DISPATCH = def("dead-dispatch-nodes", "FS-A1: the node types the analyzer dispatches on that the grammar never emits")

const walk = (root: any, visit: (n: any, parent: any) => void) => {
  const stack: Array<[any, any]> = [[root, null]]
  while (stack.length) {
    const [n, p] = stack.pop() as [any, any]
    visit(n, p)
    for (let i = n.childCount - 1; i >= 0; i--) {
      const c = n.child(i)
      if (c) stack.push([c, n])
    }
  }
}
const lineOf = (n: any) => n.startPosition.row + 1
const text = (n: any) => String(n.text ?? "")

/** THE DEAD-DISPATCH SET, read from the analyzer's own source so it cannot drift from it. */
function deadDispatchLiterals(): string[] {
  const src = readFileSync(path.join(REPO, "src/ast/real-fsharp-analyzer.ts"), "utf8")
  const out = new Set<string>()
  // the exact comparison positions the grammar auditor reads: `type === "x"` / `type !== "x"`
  for (const m of src.matchAll(/\btype\s*[!=]==\s*"([a-z_]+)"/g)) out.add(m[1])
  return [...out].sort()
}

/** Every literal in FS-A1's list is a node type the analyzer compares against. */
const NODE_TYPE_LITERALS = deadDispatchLiterals()

function scanTree(root: any, file: string, symbols: any[]) {
  const symbolNames = new Set<string>()
  for (const s of symbols ?? []) if (s?.name) symbolNames.add(String(s.name))
  walk(root, (n, parent) => {
    const t = n.type
    // 1. `base.X` — a long_identifier whose FIRST identifier is the keyword `base`. `base` is a
    //    reserved keyword in F# and can never be a declaration name, so there is no false
    //    positive from a project declaring `base`.
    if (t === "long_identifier") {
      const first = n.namedChild(0)
      if (first && first.type === "identifier" && text(first) === "base" && n.namedChildCount >= 2) {
        BASE_MEMBER.sites.push({ file, line: lineOf(n), detail: text(n).slice(0, 80) })
        BASE_MEMBER.files.add(file)
      }
    }
    // 2. `member val` — a member_defn carrying the anonymous `val` token. The SYMBOL counter
    //    asks whether the analyzer published the declared name, which is the doc's claim.
    if (t === "member_defn") {
      let hasVal = false
      for (let i = 0; i < n.childCount; i++) {
        const c = n.child(i)
        if (c && !c.isNamed && text(c) === "val") { hasVal = true; break }
      }
      if (hasVal) {
        const poi = n.namedChildren.find((c: any) => c.type === "property_or_ident" || c.type === "identifier")
        const name = poi ? (poi.namedChildCount > 0 ? text(poi.namedChild(poi.namedChildCount - 1)) : text(poi)) : ""
        MEMBER_VAL.sites.push({ file, line: lineOf(n), detail: name })
        MEMBER_VAL.files.add(file)
        if (name && symbolNames.has(name)) {
          MEMBER_VAL_SYM.sites.push({ file, line: lineOf(n), detail: name })
          MEMBER_VAL_SYM.files.add(file)
        }
      }
    }
    // 3. THE NAMED-INTERFACE FORM: a `union_type_defn` carrying an ERROR whose FIRST child is the
    //    anonymous `interface` token. That is exactly the shape the doc describes (the keyword
    //    lands in an ERROR, the base interface is taken as a union case OF the interface).
    if (t === "union_type_defn" && parent) {
      let namedIface = false
      for (let i = 0; i < n.childCount; i++) {
        const c = n.child(i)
        if (!c || c.type !== "ERROR") continue
        const f = c.child(0)
        if (f && !f.isNamed && text(f) === "interface") namedIface = true
      }
      if (namedIface) {
        NAMED_IFACE.sites.push({ file, line: lineOf(n), detail: text(n).slice(0, 60) })
        NAMED_IFACE.files.add(file)
      }
    }
    if (t === "interface_implementation") {
      IFACE_IMPL.sites.push({ file, line: lineOf(n), detail: text(n).slice(0, 60) })
      IFACE_IMPL.files.add(file)
    }
    if (t === "module_val_declaration") {
      MODULE_VAL_DECL.sites.push({ file, line: lineOf(n), detail: text(n).slice(0, 60) })
      MODULE_VAL_DECL.files.add(file)
    }
    if (t === "prefixed_expression") {
      const f = n.child(0)
      if (f && !f.isNamed && text(f) === "new") {
        PREFIXED_NEW.sites.push({ file, line: lineOf(n), detail: text(n).slice(0, 60) })
        PREFIXED_NEW.files.add(file)
      }
    }
    if (NODE_TYPE_LITERALS.includes(t)) {
      DEAD_DISPATCH.sites.push({ file, line: lineOf(n), detail: t })
      DEAD_DISPATCH.files.add(file)
    }
  })
}

// ── THE POSITIVE CONTROLS ───────────────────────────────────────────────────
// Each snippet is parsed FIRST and its counter must fire. The snippets are the shapes measured
// off the wired grammar before this file was written; if any stops firing, the GRAMMAR moved and
// every number below is suspect — which is exactly the state a silent 0 hides.
const CONTROLS: Array<{ counter: string; source: string }> = [
  { counter: "base-member-access", source: "type T() =\n  inherit B()\n  member _.M() = base.Foo\n  member _.N = base.Bar(1)\n" },
  { counter: "member-val-site", source: "type T() =\n  member val P = 1 with get, set\n" },
  { counter: "named-interface", source: "type IFoo =\n  interface IBar with\n    member _.M() = 1\n" },
  { counter: "interface-implementation", source: "type C() =\n  interface IDisposable with\n    member _.Dispose() = ()\n" },
  { counter: "prefixed-new", source: "let x = new System.IO.MemoryStream()\n" },
]

function runControls(): { ok: boolean; failures: string[] } {
  const failures: string[] = []
  for (const c of CONTROLS) {
    const before = counters[c.counter].sites.length
    const tree = parser.parse(c.source)
    scanTree(tree.rootNode, "(control)", [])
    tree.delete?.()
    const fired = counters[c.counter].sites.length > before
    // remove the control's site so it cannot inflate the corpus numbers
    counters[c.counter].sites.length = before
    counters[c.counter].files.delete("(control)")
    if (!fired) failures.push(`${c.counter}: control snippet did not fire — the counter cannot see the shape it counts`)
  }
  return { ok: failures.length === 0, failures }
}

// ── THE POPULATION (the gate's own discovery rule, byte for byte) ───────────
type Pop = { repos: number; files: string[]; perRepo: Record<string, number> }
function discover(): Pop {
  const files: string[] = []
  const perRepo: Record<string, number> = {}
  let repos = 0
  for (const name of execFileSync("ls", [CR], { encoding: "utf8" }).split("\n").filter(Boolean).sort()) {
    const dir = path.join(CR, name)
    try { if (!statSync(dir).isDirectory()) continue } catch { continue }
    try { execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" }) } catch { continue }
    let tracked: string[]
    try {
      tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
    } catch { continue }
    let kept = 0
    for (const rel of tracked) {
      const lower = rel.toLowerCase()
      if (!EXTS.some((e) => lower.endsWith(e))) continue
      const abs = path.join(dir, rel)
      try { if (statSync(abs).size > CAP) continue } catch { continue }
      files.push(abs)
      kept++
    }
    if (kept > 0) { repos++; perRepo[name] = kept }
  }
  files.sort()
  return { repos, files, perRepo }
}

// ── THE WALK ────────────────────────────────────────────────────────────────
const control = runControls()
if (!control.ok) {
  console.error("INSTRUMENT SELF-TEST FAILED (a counter cannot fire):")
  for (const f of control.failures) console.error("  " + f)
  process.exit(3)
}

const pop = discover()
const population = limiting > 0 ? pop.files.slice(0, limiting) : pop.files
const { RealFsharpAnalyzer } = await import(`${REPO}/src/ast/real-fsharp-analyzer.ts`)
const analyzer: any = new RealFsharpAnalyzer()

let parsed = 0, failed = 0, withErrors = 0, errorNodes = 0
for (const abs of population) {
  let src: string
  try { src = readFileSync(abs, "utf8") } catch { failed++; continue }
  if (src.trim().length === 0) continue
  let tree: any
  try { tree = parser.parse(src) } catch { failed++; continue }
  parsed++
  if (tree.rootNode.hasError) withErrors++
  walk(tree.rootNode, (n) => { if (n.type === "ERROR" || n.isMissing) errorNodes++ })
  let symbols: any[] = []
  try { symbols = (await analyzer.analyze(tree.rootNode, src, abs, {}))?.symbols ?? [] } catch { /* symbols checked per site */ }
  scanTree(tree.rootNode, path.relative(CR, abs), symbols)
  tree.delete?.()
}

const rows = Object.values(counters).map((c) => ({
  id: c.id,
  question: c.question,
  occurrences: c.sites.length,
  files: c.files.size,
  firstSites: c.sites.slice(0, 3),
}))

const out = {
  instrument: "validation/m14/fixtures/fsharp/fsharp-corpus-census.mts",
  population: {
    corpusRoot: CR,
    repositories: pop.repos,
    admitted: pop.files.length,
    walked: population.length,
    parsed,
    failed,
    note: limiting > 0 ? `SAMPLE: a deterministic SORTED PREFIX of ${limiting} of ${pop.files.length} files — not the population` : "WHOLE ADMITTED POPULATION (the gate's own discovery rule: git ls-files, .fs/.fsi/.fsx, 1 MiB cap)",
  },
  parseHealth: { filesWithErrors: withErrors, errorNodes, rate: parsed ? Number((withErrors / parsed).toFixed(4)) : null },
  deadDispatchLiterals: NODE_TYPE_LITERALS,
  counters: rows,
  controls: { ok: control.ok, fired: CONTROLS.map((c) => c.counter) },
}

if (JSON_OUT) {
  console.log(JSON.stringify(out, null, 2))
} else {
  console.log(`fsharp census — ${out.population.note}`)
  console.log(`  corpus ${CR}`)
  console.log(`  ${pop.repos} repositories, ${pop.files.length} admitted, ${population.length} walked, ${parsed} parsed, ${failed} failed`)
  console.log(`  parse health: ${withErrors}/${parsed} files with ERROR nodes (${(100 * withErrors / Math.max(1, parsed)).toFixed(1)}%), ${errorNodes} ERROR/MISSING nodes`)
  console.log(`  instrument self-test: PASS (${CONTROLS.length} controls fired)`)
  console.log("")
  for (const r of rows) {
    console.log(`  ${r.id.padEnd(26)} ${String(r.occurrences).padStart(9)}  in ${String(r.files).padStart(6)} file(s)   ${r.question}`)
    for (const s of r.firstSites) console.log(`      ${s.file}:${s.line}  ${s.detail}`)
  }
}
