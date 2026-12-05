/**
 * owner-withdrawal-loss-probe — IS A LANE **LOSING** EDGES TO THE OWNER CHANNEL'S WITHDRAWAL DESIGN?
 *
 * ## The defect this measures (R140, established on rust)
 *
 * `classifyEdge` (`incoming-rule.ts:2311`) treats a DECLINED owner as **authoritative negative**:
 * `claimOwnerCarryingTargets` (`member-owner-resolution.ts:194`) WITHDRAWS the name binding for every
 * `calls`/`uses` row carrying `metadata.owner`, and a row the channel then declines stays NULL — no
 * fall-through to the name model. So the key does not ADD information; it REPLACES a working binding
 * with one that frequently cannot bind.
 *
 * Measured on rust, whole population, six arms: sealing the key loses 9,691–19,753 net. **Rust
 * publishes no owner today, so it loses nothing.** Every lane that DOES publish the key is exposed
 * to this, and none of them has been measured for it.
 *
 * ## What this measures, and why it is a measurement and not an edit
 *
 * For each row the ANALYZER actually emits carrying `metadata.owner`, it runs the gate's OWN
 * `classifyEdge` twice — changing exactly ONE argument:
 *
 *   AS SHIPPED  `ownerChannel = { outcome: "declined" }`   -> the store withdrew the binding; NULL.
 *   FALL-THROUGH `ownerChannel = undefined`                 -> the name model decides, as if the
 *                                                             withdrawal had not happened.
 *
 * The delta is `fallThrough - shipped` per lane. **NEGATIVE means the lane is LOSING edges today**:
 * the rows it publishes an owner for are rows the channel declines and the name model would have
 * resolved. NEGATIVE is the fleet-wide defect. ZERO means the lane's owners always bind, and the
 * design costs it nothing.
 *
 * This is the neutralisation SIMULATED, exactly as asked: no shared file is edited, and the two
 * answers come from the same classifier over the same population in one pass.
 *
 * ## Row selection: what the store WITHDRAWS, not what the probe wishes
 *
 * A row is the channel's input iff it is `calls`/`uses` AND its metadata carries a non-empty string
 * `owner` — the same predicate `claimOwnerCarryingTargets` uses (`metadata LIKE '%"owner":%'` then a
 * parsed-key test). The probe reads the analyzer's emitted `metadata.owner` directly rather than
 * re-deriving it, so a lane that spells the key through a helper is still counted.
 *
 * ## The controls (a probe that cannot fail is not evidence)
 *
 *   C1 AN ALWAYS-BINDING OWNER: a synthetic row whose owner names a class that declares the member ->
 *      shipped and fall-through AGREE, delta 0. Proves the probe does not manufacture a loss.
 *   C2 A DECLINED-AND-NAME-RESOLVED ROW: a unique name, an owner nothing declares -> shipped
 *      `unresolved`, fall-through `resolved`. Proves the probe CAN see the loss it exists to find.
 *   C3 A DECLINED-AND-NAME-UNRESOLVED ROW: an absent name -> both `unresolved`, delta 0. Proves the
 *      fall-through arm is not simply "answer resolved for everything".
 *   C4 THE POPULATION ARM IS LIVE: at least one row in the run carried `metadata.owner`. A lane with
 *      zero input rows would otherwise report a clean zero that means "not measured".
 *
 * ## Read-only
 *
 * Reads the corpus and runs the shipped analyzer. Writes nothing but the optional --json artifact.
 *
 * Run: BB_CORPUS_ROOT=… bun run script/m14/owner-withdrawal-loss-probe.ts --lang=python --ext=py [--limit=N]
 */
import * as fs from "node:fs"
import * as path from "node:path"
import { execFileSync } from "node:child_process"

const ROOT = path.resolve((import.meta as any).dirname, "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const argOf = (f: string): string | null => { const j = process.argv.find((a) => a.startsWith(`${f}=`)); return j ? j.slice(f.length + 1) : null }
const LANG = argOf("--lang") ?? "python"
const EXT = argOf("--ext") ?? "py"
const LIMIT = Number(argOf("--limit") ?? "0") || 0
const JSON_OUT = argOf("--json")
const MAX_BYTES = 1024 * 1024

/** lane id -> the module path of its analyzer, and the class its `getAnalyzer` returns. */
const ANALYZERS: Record<string, { mod: string; cls: string }> = {
  rust: { mod: "src/ast/real-rust-analyzer.ts", cls: "RealRustAnalyzer" },
  python: { mod: "src/ast/real-python-analyzer.ts", cls: "RealPythonAnalyzer" },
  typescript: { mod: "src/ast/real-typescript-analyzer.ts", cls: "RealTypeScriptAnalyzer" },
  java: { mod: "src/ast/real-java-analyzer.ts", cls: "RealJavaAnalyzer" },
  cpp: { mod: "src/ast/real-cpp-analyzer.ts", cls: "RealCppAnalyzer" },
  c: { mod: "src/ast/real-c-analyzer.ts", cls: "RealCAnalyzer" },
}
const spec = ANALYZERS[LANG]
if (!spec) { console.error(`no analyzer registered for --lang=${LANG}; known: ${Object.keys(ANALYZERS).join(", ")}`); process.exit(2) }

// ── admitted population, the GATE's rule ──────────────────────────────────────────────────────────
type Pop = { file: string; repo: string }
const files: Pop[] = []
for (const repo of fs.readdirSync(CR).filter((d) => !d.startsWith(".")).sort()) {
  const dir = path.join(CR, repo)
  let tracked: string[] = []
  try { tracked = execFileSync("git", ["ls-files", "-z"], { cwd: dir, maxBuffer: 512 * 1024 * 1024, encoding: "utf8" }).split("\u0000").filter(Boolean) } catch { continue }
  for (const rel of tracked) {
    if (!rel.endsWith(`.${EXT}`)) continue
    const abs = path.join(dir, rel)
    let st: fs.Stats
    try { st = fs.statSync(abs) } catch { continue }
    if (!st.isFile() || st.size > MAX_BYTES) continue
    files.push({ file: abs, repo })
  }
}
const wanted = LIMIT > 0 ? files.slice(0, LIMIT) : files

const rule: any = await import(path.join(ROOT, "script/m14/incoming-rule.ts"))
const { classifyEdge } = rule
const engineMod: any = await import(path.join(ROOT, "src/ast/engine.ts"))
const parser: any = await engineMod.getParser(LANG)
const analyzerMod: any = await import(path.join(ROOT, spec.mod))
const analyzer: any = new analyzerMod[spec.cls]()

const num = (x: any): number => (typeof x === "number" && Number.isFinite(x) ? x : 0)

type Rec = { file: string; name: string; kind: string; line: number; endLine: number; ownerName: string | null; superTypes: string[] }
type Row = {
  target: string; file: string; repo: string; line: number | null; label: string
  owner: string | null; claim: any; ownFileDeclares: boolean
}

const recsByRepo = new Map<string, Rec[]>()
const declByRepo = new Map<string, Map<string, number>>()
const kindsByRepo = new Map<string, Map<string, Set<string>>>()
const rows: Row[] = []
let parsed = 0
let failed = 0

for (const p of wanted) {
  const content = fs.readFileSync(p.file, "utf8")
  let tree: any
  try { tree = parser.parse(content); if (!tree) { failed++; continue } } catch { failed++; continue }
  let res: any
  try { res = analyzer.analyze(tree.rootNode, content, p.file, { projectRoot: CR }) } catch { failed++; continue }
  parsed++
  const recs = recsByRepo.get(p.repo) ?? (recsByRepo.set(p.repo, []), recsByRepo.get(p.repo)!)
  let decl = declByRepo.get(p.repo); if (!decl) declByRepo.set(p.repo, (decl = new Map()))
  let kinds = kindsByRepo.get(p.repo); if (!kinds) kindsByRepo.set(p.repo, (kinds = new Map()))
  const symbolsInFile = new Set<string>()
  for (const s of Array.isArray(res?.symbols) ? res.symbols : []) {
    const name = String(s?.name ?? ""); if (!name) continue
    const kind = String(s?.kind ?? "")
    decl.set(name, (decl.get(name) ?? 0) + 1); symbolsInFile.add(name)
    const fqn = (s?.metadata as any)?.fqn
    if (typeof fqn === "string" && fqn && fqn !== name) decl.set(fqn, (decl.get(fqn) ?? 0) + 1)
    let ks = kinds.get(name); if (!ks) kinds.set(name, (ks = new Set())); ks.add(kind)
    recs.push({
      file: p.file, name, kind,
      line: num(s?.range?.startLine), endLine: num(s?.range?.endLine) || num(s?.range?.startLine),
      ownerName: typeof s?.ownerName === "string" && s.ownerName.length > 0 ? s.ownerName : null,
      superTypes: Array.isArray(s?.superTypes) ? s.superTypes.filter((x: any) => typeof x === "string" && x.length > 0) : [],
    })
  }
  for (const rel of Array.isArray(res?.relationships) ? res.relationships : []) {
    const label = String(rel?.type ?? "")
    if (label !== "calls" && label !== "uses") continue
    const target = String(rel?.target ?? ""); if (!target) continue
    // THE STORE'S OWN PREDICATE: a non-empty string `owner` in metadata.
    const rawOwner = (rel?.metadata as any)?.owner
    const owner = typeof rawOwner === "string" && rawOwner.length > 0 ? rawOwner : null
    rows.push({
      target, file: p.file, repo: p.repo,
      line: typeof rel?.line_number === "number" ? rel.line_number : null,
      label, owner, claim: rule.externalClaimOf(rel),
      ownFileDeclares: symbolsInFile.has(target),
    })
  }
}

// ── the two arms, over the SAME rows, differing in ONE argument ───────────────────────────────────
type Arm = { resolved: number; amb: number; unresolved: number; declined: number; declinedAndResolvable: number }
const arms = { shipped: { resolved: 0, amb: 0, unresolved: 0, declined: 0, declinedAndResolvable: 0 } as Arm,
               fallThrough: { resolved: 0, amb: 0, unresolved: 0, declined: 0, declinedAndResolvable: 0 } as Arm }
let inputRows = 0
const byLabel: Record<string, { input: number; shippedResolved: number; fallResolved: number }> = {}

const oc: any = await import(path.join(ROOT, "script/m14/owner-channel.ts"))
const poolsByRepo = new Map<string, any>()
for (const [repo, recs] of recsByRepo) poolsByRepo.set(repo, oc.buildOwnerProjectPools(recs))

const bump = (a: Arm, out: string) => {
  if (out === "resolved") a.resolved++
  else if (out === "ambDeclOnly" || out === "ambBoth") a.amb++
  else a.unresolved++
}
for (const r of rows) {
  if (r.owner === null) continue
  inputRows++
  const decl = declByRepo.get(r.repo) ?? new Map()
  const kinds = kindsByRepo.get(r.repo) ?? new Map()
  const v = oc.ownerChannelVerdict(poolsByRepo.get(r.repo) ?? oc.EMPTY_OWNER_POOLS, {
    type: r.label, target: r.target, owner: r.owner, srcFile: r.file, line: r.line,
  })
  const shipped = classifyEdge(decl, kinds, r.target, r.claim, undefined, false, r.ownFileDeclares, { outcome: v.outcome })
  const fall = classifyEdge(decl, kinds, r.target, r.claim, undefined, false, r.ownFileDeclares, undefined)
  bump(arms.shipped, shipped.outcome)
  bump(arms.fallThrough, fall.outcome)
  if (v.outcome === "declined") {
    arms.shipped.declined++
    if (fall.outcome === "resolved") { arms.shipped.declinedAndResolvable++; arms.fallThrough.declinedAndResolvable++ }
  }
  const b = byLabel[r.label] ?? (byLabel[r.label] = { input: 0, shippedResolved: 0, fallResolved: 0 })
  b.input++
  if (shipped.outcome === "resolved") b.shippedResolved++
  if (fall.outcome === "resolved") b.fallResolved++
}

// ── CONTROLS ──────────────────────────────────────────────────────────────────────────────────────
const controls: Array<{ id: string; question: string; fired: boolean; detail: string }> = []
{
  // C1 — an owner that BINDS: both arms agree.
  const recs = [
    { file: "a.py", name: "Alpha", kind: "class", line: 1, endLine: 60, ownerName: null, superTypes: [] },
    { file: "a.py", name: "run", kind: "method", line: 5, endLine: 8, ownerName: "Alpha", superTypes: [] },
  ] as Rec[]
  const pools = oc.buildOwnerProjectPools(recs)
  const v = oc.ownerChannelVerdict(pools, { type: "calls", target: "run", owner: "Alpha", srcFile: "a.py", line: 6 })
  const d = new Map([["run", 1]]); const k = new Map([["run", new Set(["method"])]])
  const s = classifyEdge(d, k, "run", null, undefined, false, true, { outcome: v.outcome })
  const f = classifyEdge(d, k, "run", null, undefined, false, true, undefined)
  controls.push({ id: "C1", question: "does an owner that BINDS give the SAME answer in both arms (delta 0)?", fired: s.outcome === "resolved" && f.outcome === "resolved" && v.outcome === "resolved", detail: `shipped=${s.outcome} fall=${f.outcome} verdict=${v.outcome}` })
}
{
  // C2 — the loss mechanism itself: a unique name, an owner nothing declares.
  const d = new Map([["solo", 1]]); const k = new Map([["solo", new Set(["method"])]])
  const s = classifyEdge(d, k, "solo", null, undefined, false, true, { outcome: "declined" })
  const f = classifyEdge(d, k, "solo", null, undefined, false, true, undefined)
  controls.push({ id: "C2", question: "does a DECLINED owner on a UNIQUE name read unresolved when shipped and resolved on fall-through? (the loss the probe exists to find)", fired: s.outcome === "unresolved" && f.outcome === "resolved", detail: `shipped=${s.outcome} fall=${f.outcome}` })
}
{
  // C3 — the fall-through arm is not "resolved for everything".
  const d = new Map([["absent", 0]]); const k = new Map<string, Set<string>>()
  const s = classifyEdge(d, k, "absent", null, undefined, false, false, { outcome: "declined" })
  const f = classifyEdge(d, k, "absent", null, undefined, false, false, undefined)
  controls.push({ id: "C3", question: "does an ABSENT name read unresolved in BOTH arms? (fall-through is not an unconditional yes)", fired: s.outcome === "unresolved" && f.outcome === "unresolved", detail: `shipped=${s.outcome} fall=${f.outcome}` })
}
{
  controls.push({ id: "C4", question: `did the run carry ANY row with metadata.owner? (a lane with 0 input is UNMEASURED, not clean)`, fired: inputRows > 0, detail: `${inputRows} input row(s) over ${parsed} parsed file(s)` })
}

const deltaResolved = arms.fallThrough.resolved - arms.shipped.resolved
const out = {
  lang: LANG, ext: EXT,
  population: { files: wanted.length, parsed, failed, repos: recsByRepo.size },
  channelInputRows: inputRows,
  shipped: arms.shipped, fallThrough: arms.fallThrough,
  deltaResolved,
  verdict: deltaResolved < 0 ? "LANE IS LOSING EDGES" : deltaResolved > 0 ? "lane GAINS from the withdrawal" : "no movement",
  byLabel, controls,
}
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 2))

console.log(`${LANG}  population files=${wanted.length} parsed=${parsed} failed=${failed} repos=${recsByRepo.size}`)
console.log(`channel input rows (carry metadata.owner, calls|uses) = ${inputRows}`)
console.log("")
console.log("arm            resolved      amb  unresolved   [declined rows · of which the name model would resolve]")
console.log(`AS SHIPPED    ${String(arms.shipped.resolved).padStart(8)} ${String(arms.shipped.amb).padStart(8)} ${String(arms.shipped.unresolved).padStart(11)}   ${arms.shipped.declined} · ${arms.shipped.declinedAndResolvable}`)
console.log(`FALL-THROUGH  ${String(arms.fallThrough.resolved).padStart(8)} ${String(arms.fallThrough.amb).padStart(8)} ${String(arms.fallThrough.unresolved).padStart(11)}`)
console.log(`DELTA resolved = ${deltaResolved >= 0 ? "+" : ""}${deltaResolved}   -> ${out.verdict}`)
console.log("")
for (const [k, v] of Object.entries(byLabel)) console.log(`  ${k}: input=${v.input} shippedResolved=${v.shippedResolved} fallResolved=${v.fallResolved} delta=${v.fallResolved - v.shippedResolved}`)
console.log("")
for (const c of controls) console.log(`CONTROL ${c.id} ${c.fired ? "FIRED" : "DID NOT FIRE"} — ${c.question} :: ${c.detail}`)
const ok = controls.every((c) => c.fired)
console.log(ok ? "RESULT controls all fire" : "RESULT a control did not fire — the measurement is not trustworthy")
process.exit(ok ? 0 : 1)
