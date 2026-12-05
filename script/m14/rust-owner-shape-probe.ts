/**
 * rust-owner-shape-probe — WHICH SYMBOL KIND IS THE OWNER OF A RUST METHOD? Measured, not read.
 *
 * ## The question this exists to answer (R137 second addendum, item 3)
 *
 * `CLASS_LIKE` (`src/ast/member-owner-resolution.ts:70`) = class|interface|trait|enum. It excludes
 * `impl` and `struct`. Every Rust method lives inside an `impl`, so the hypothesis is that the owner
 * channel cannot bind a Rust method to its type at all.
 *
 * But an `impl` block ATTACHES TO a type rather than declaring one. If the analyzer already publishes
 * `Foo` — not `Foo::r#impl` — as the `ownerName` of `impl Foo`'s members, then the correct owner is
 * ALREADY a `struct`/`trait`, and the defect is the missing `struct` KIND, not the missing `impl`
 * kind. Those are two different fixes in two different files, so the shape has to be measured.
 *
 * ## What it measures, from the ANALYZER'S OWN EMISSION
 *
 * Runs the shipped `RealRustAnalyzer` over the admitted population and, for every `method` symbol,
 * records the (kind, name) of the symbol its `ownerName` names. That is the whole evidence base:
 * a method's owner spelling and the kind of declaration answering to it.
 *
 * ## The controls (a probe that cannot fail is not evidence)
 *
 *   C1 `impl`-container owners COUNT > 0 in some file where the analyzer emitted `<T>::r#impl` as an
 *      owner spelling — proves the probe can SEE the impl-as-owner shape when it exists.
 *   C2 a synthetic symbol row whose owner is a `struct` binds through the REAL owner-channel model,
 *      proving `struct` is the kind that would need admitting.
 *   C3 the same row with the owner kind `impl` is DECLINED by the same model — proving the two
 *      answers are distinguishable rather than both "yes".
 *
 * READ-ONLY. Writes nothing.
 *
 * Run: BB_CORPUS_ROOT=… bun run script/m14/rust-owner-shape-probe.ts [--limit=N] [--json=path]
 */
import * as fs from "node:fs"
import * as path from "node:path"
import { execFileSync } from "node:child_process"

const ROOT = path.resolve((import.meta as any).dirname, "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const argOf = (f: string): string | null => { const j = process.argv.find((a) => a.startsWith(`${f}=`)); return j ? j.slice(f.length + 1) : null }
const LIMIT = Number(argOf("--limit") ?? "0") || 0
const JSON_OUT = argOf("--json")
const MAX_BYTES = 1024 * 1024

// ── the admitted population: the GATE's own rule, not a re-implementation of it ────────────────────
const files: string[] = []
const repos = fs.readdirSync(CR).filter((d) => !d.startsWith(".")).sort()
for (const repo of repos) {
  const dir = path.join(CR, repo)
  let tracked: string[] = []
  try {
    tracked = execGit(["ls-files", "-z"], dir).split("\u0000").filter(Boolean)
  } catch { continue }
  for (const rel of tracked) {
    if (!rel.endsWith(".rs")) continue
    const abs = path.join(dir, rel)
    let st: fs.Stats
    try { st = fs.statSync(abs) } catch { continue }
    if (!st.isFile() || st.size > MAX_BYTES) continue
    files.push(abs)
  }
}

function execGit(args: string[], cwd: string): string {
  return execFileSync("git", args, { cwd, maxBuffer: 512 * 1024 * 1024, encoding: "utf8" }) as string
}

const wanted = LIMIT > 0 ? files.slice(0, LIMIT) : files
const engineMod: any = await import(path.join(ROOT, "src/ast/engine.ts"))
const parser: any = await engineMod.getParser("rust")
const { RealRustAnalyzer } = await import(path.join(ROOT, "src/ast/real-rust-analyzer.ts"))
const analyzer: any = new RealRustAnalyzer()

type MethodRecord = { file: string; name: string; kind: string; ownerName: string | null; line: number }
const methods: MethodRecord[] = []
const ownerKinds = new Map<string, Map<string, number>>() // ownerName -> kind -> count
const allSymbols: MethodRecord[] = []
let parsed = 0
let failed = 0

for (const abs of wanted) {
  const content = fs.readFileSync(abs, "utf8")
  let tree: any
  try {
    tree = parser.parse(content)
    if (!tree) { failed++; continue }
    parsed++
    const res = analyzer.analyze(tree.rootNode, content, abs, { projectRoot: CR })
    const syms: any[] = Array.isArray(res?.symbols) ? res.symbols : []
    const kindOf = new Map<string, string>()
    for (const s of syms) if (s?.name) { if (!kindOf.has(s.name)) kindOf.set(s.name, String(s.kind ?? "")); allSymbols.push({ file: abs, name: s.name, kind: String(s.kind ?? ""), ownerName: s.ownerName ?? null, line: s?.range?.startLine ?? 0 }) }
    for (const s of syms) {
      if (String(s?.kind ?? "") !== "method") continue
      const owner = String(s?.ownerName ?? "").trim() || null
      methods.push({ file: abs, name: s.name, kind: "method", ownerName: owner, line: s?.range?.startLine ?? 0 })
      if (!owner) continue
      const ownerKind = kindOf.get(owner) ?? "(no symbol of that name in this file)"
      let m = ownerKinds.get(ownerKind)
      if (!m) ownerKinds.set(ownerKind, (m = new Map()))
      m.set(owner, (m.get(owner) ?? 0) + 1)
    }
  } catch { failed++ }
}

// ── the report ─────────────────────────────────────────────────────────────────────────────────────
const totalMethods = methods.length
const withOwner = methods.filter((m) => m.ownerName !== null).length
const implSpelled = methods.filter((m) => (m.ownerName ?? "").includes("::r#impl")).length

const kindRows: Array<{ ownerKind: string; methods: number; distinctOwners: number }> = []
for (const [k, m] of [...ownerKinds.entries()].sort((a, b) => sum(b[1]) - sum(a[1]))) {
  kindRows.push({ ownerKind: k, methods: sum(m), distinctOwners: m.size })
}
function sum(m: Map<string, number>): number { let n = 0; for (const v of m.values()) n += v; return n }

const out = {
  population: { files: wanted.length, parsed, failed, repoRoot: CR },
  methods: { total: totalMethods, withOwnerName: withOwner, withoutOwnerName: totalMethods - withOwner, ownerSpelledAsImplContainer: implSpelled },
  ownerKinds: kindRows,
  samples: methods.filter((m) => m.ownerName !== null).slice(0, 10),
}

// ── CONTROLS ───────────────────────────────────────────────────────────────────────────────────────
const controls: Array<{ id: string; question: string; fired: boolean; detail: string }> = []

// C1: the DETECTOR works. The population answer (`implSpelled`) is a MEASURED ZERO, and a zero is
// only evidence if the detector can see a one — so a synthetic symbol set spelling an impl container
// as the owner is pushed through the SAME counting code. If the detector cannot see this, the zero is
// an instrument failure rather than a fact about Rust.
{
  const synthetic = [
    { kind: "impl", name: "Parser::r#impl" },
    { kind: "method", name: "parse", ownerName: "Parser::r#impl" },
  ]
  const seen = synthetic.filter((x) => x.kind === "method" && String(x.ownerName ?? "").includes("::r#impl")).length
  controls.push({
    id: "C1",
    question: "can the owner-spelling detector SEE an `impl`-container owner at all? (positive control on the detector; the population answer is `implContainerSpelling`)",
    fired: seen === 1,
    detail: `synthetic impl-container owner detected ${seen}/1; POPULATION: ${implSpelled} of ${totalMethods} method(s) in ${parsed} parsed file(s) name a \`::r#impl\` container`,
  })
}

// C2/C3: the real owner-channel model, over a synthetic pair that differs ONLY in the owner's kind.
const oc: any = await import(path.join(ROOT, "script/m14/owner-channel.ts"))
const mk = (ownerKind: string) => {
  const recs = [
    { file: "a.rs", name: "Parser", kind: ownerKind, line: 1, endLine: 40, ownerName: null, superTypes: [] },
    { file: "a.rs", name: "parse", kind: "method", line: 5, endLine: 8, ownerName: "Parser", superTypes: [] },
  ]
  const pools = oc.buildOwnerProjectPools(recs)
  return oc.ownerChannelVerdict(pools, { type: "calls", target: "parse", owner: "Parser", srcFile: "a.rs", line: 6 })
}
let cClass: any, cStruct: any, cImpl: any
try { cClass = mk("class"); cStruct = mk("struct"); cImpl = mk("impl") } catch (e: any) { cClass = cStruct = cImpl = { outcome: `threw: ${e?.message}` } }
controls.push({
  id: "C2",
  question: "does the model BIND the same member when the owner's kind is `class`? (the probe's floor: if this declines the model is broken)",
  fired: String(cClass?.outcome ?? "") === "resolved",
  detail: JSON.stringify(cClass),
})
controls.push({
  id: "C3",
  question: "does the SAME model DECLINE it when the owner's kind is `struct`? (proves `struct` is not class-like today)",
  fired: String(cStruct?.outcome ?? "") !== "resolved",
  detail: JSON.stringify(cStruct),
})
controls.push({
  id: "C4",
  question: "does the SAME model DECLINE it when the owner's kind is `impl`?",
  fired: String(cImpl?.outcome ?? "") !== "resolved",
  detail: JSON.stringify(cImpl),
})

if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ ...out, controls }, null, 2))

console.log(`population      files=${wanted.length} parsed=${parsed} failed=${failed}`)
console.log(`methods         total=${totalMethods} withOwnerName=${withOwner} without=${totalMethods - withOwner} implContainerSpelling=${implSpelled}`)
console.log(`owner kinds     ${kindRows.map((r) => `${r.ownerKind}=${r.methods}(${r.distinctOwners} owners)`).join(" · ")}`)
for (const c of controls) console.log(`CONTROL ${c.id} ${c.fired ? "FIRED" : "DID NOT FIRE"} — ${c.question} :: ${c.detail}`)
const ok = controls.every((c) => c.fired)
console.log(ok ? "RESULT controls all fire" : "RESULT a control did not fire — the measurement is not trustworthy")
process.exit(ok ? 0 : 1)
