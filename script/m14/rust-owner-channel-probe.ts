/**
 * rust-owner-channel-probe — WHAT DOES THE OWNER CHANNEL DO ON RUST `calls` ROWS TODAY, AND WHAT WOULD
 * SEALING THE KEY COST OR BUY? Measured with the GATE'S OWN `classifyEdge`, both ways, in one pass.
 *
 * ## Why this exists (R137 second addendum, items 1 and 2)
 *
 * R136/R137 established that the owner channel is a real resolution channel, and that an owner the
 * channel cannot bind is WORSE than no owner: `classifyEdge` treats a decline as authoritative
 * negative and `claimOwnerCarryingTargets` WITHDRAWS the name binding for every row carrying
 * `metadata.owner`. So "does rust publish the key" is not the question. The question is what feeding
 * it COSTS, and no grep can answer that.
 *
 * ## The baseline is the GATE, not a re-implementation (R134)
 *
 * `script/m14/incoming-rule.ts:classifyEdge` is the ONE definition of "unresolved" in this programme.
 * An instrument that re-implements it disagrees with it, and the disagreement always invents work
 * (R134 measured 1,200 non-existent go defects that way). So EVERY arm below calls the real
 * `classifyEdge`, over a per-PROJECT key space built the way the gate builds it.
 *
 * The one argument that varies between arms is `ownerChannel`: `undefined` for the today arm, and the
 * arbiter's own `ownerChannelVerdict` for the sealed arms. Nothing else changes.
 *
 * ## The arms
 *
 *   A. TODAY            — no `metadata.owner` is published, so the row is not the channel's input.
 *   B. SEALED           — owner = the source method's `ownerName`, CLASS_LIKE as shipped.
 *   C. SEALED + `struct`— the same, with `struct` admitted to the class-like set (R137's proposal).
 *   D. SEALED + `impl`  — R137's original hypothesis. Rust's producer spells the owner as the TYPE,
 *                         and an `impl` symbol is named `<T>::r#impl`, so this arm is expected nil;
 *                         the control proves it is nil for that reason and not because it was not run.
 *   E/F. the same two under the STORE's member-link rule (owner name, no extent containment), which
 *        is the link `parallel-indexer.ts` actually uses and which the arbiter's builder does not.
 *
 * ## The controls (a probe that cannot fail is not evidence)
 *
 *   C1 `class` owner binds — the model is not broken.
 *   C2 an ABSENT owner declines `ownerAbsent` — the probe does not answer yes to everything.
 *   C3 an owner naming 2+ class-like declarations, with no in-file declaration claiming identity,
 *      declines `ownerAmbiguous` — the ambiguity clause is live.
 *   C4 admitting `struct` turns a synthetic decline into a resolve — the B/C difference is the LIST,
 *      not the data.
 *   C5 admitting `impl` does NOT bind a member whose owner is spelled as its TYPE — the D arm is nil
 *      for the structural reason claimed.
 *   C6 the GATE'S OWN `classifyEdge` resolves a name it should resolve and reports `unresolved` for
 *      a row whose owner the channel declines — the gate arm is live in BOTH directions.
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

// ── the admitted population: the GATE's own rule ──────────────────────────────────────────────────
type Pop = { file: string; repo: string }
const files: Pop[] = []
for (const repo of fs.readdirSync(CR).filter((d) => !d.startsWith(".")).sort()) {
  const dir = path.join(CR, repo)
  let tracked: string[] = []
  try { tracked = execFileSync("git", ["ls-files", "-z"], { cwd: dir, maxBuffer: 512 * 1024 * 1024, encoding: "utf8" }).split("\u0000").filter(Boolean) } catch { continue }
  for (const rel of tracked) {
    if (!rel.endsWith(".rs")) continue
    const abs = path.join(dir, rel)
    let st: fs.Stats
    try { st = fs.statSync(abs) } catch { continue }
    if (!st.isFile() || st.size > MAX_BYTES) continue
    files.push({ file: abs, repo })
  }
}
const wanted = LIMIT > 0 ? files.slice(0, LIMIT) : files

const oc: any = await import(path.join(ROOT, "script/m14/owner-channel.ts"))
const rule: any = await import(path.join(ROOT, "script/m14/incoming-rule.ts"))
const { classifyEdge } = rule
const engineMod: any = await import(path.join(ROOT, "src/ast/engine.ts"))
const parser: any = await engineMod.getParser("rust")
const { RealRustAnalyzer } = await import(path.join(ROOT, "src/ast/real-rust-analyzer.ts"))
const analyzer: any = new RealRustAnalyzer()

type Rec = { file: string; name: string; kind: string; line: number; endLine: number; ownerName: string | null; superTypes: string[] }

/** Alternate class-like sets, applied by relabelling the admitted kind as `class` so the arbiter's
 *  own builder keeps the record. Every other clause stays the arbiter's own code. */
const BASE = new Set(["class", "interface", "trait", "enum"])
const STRUCT = new Set([...BASE, "struct"])
const IMPL = new Set([...BASE, "impl"])
const buildArbiterPools = (recs: Rec[], classLike: Set<string>) => {
  const kept = recs.filter((r) => classLike.has(r.kind) || (r.ownerName && r.ownerName.length > 0) || r.superTypes.length > 0)
  const relabelled = kept.map((r) => (classLike.has(r.kind) && !BASE.has(r.kind) ? { ...r, kind: "class" } : r))
  return oc.buildOwnerProjectPools(relabelled)
}
/** THE STORE'S link rule (`parallel-indexer.ts:5454`): the owner NAME names the owner; containment is
 *  tested against the member's own line, not against the type's declaration extent. */
const buildStorePools = (recs: Rec[], classLike: Set<string>) => {
  const byFile = new Map<string, Map<string, Rec[]>>()
  const superTypesByKey = new Map<string, string[]>()
  const classLikeByName = new Map<string, Rec[]>()
  const membersByOwnerKey = new Map<string, Map<string, { key: string; kind: string }[]>>()
  const key = (r: Rec) => `${r.file}\u0000${r.name}\u0000${r.line}`
  for (const r of recs) {
    if (!classLike.has(r.kind)) continue
    let f = byFile.get(r.file); if (!f) byFile.set(r.file, (f = new Map()))
    const l = f.get(r.name) ?? (f.set(r.name, []), f.get(r.name)!); l.push(r)
    const bn = classLikeByName.get(r.name) ?? (classLikeByName.set(r.name, []), classLikeByName.get(r.name)!); bn.push(r)
    if (r.superTypes.length > 0) superTypesByKey.set(key(r), r.superTypes)
  }
  for (const r of recs) {
    if (!r.ownerName) continue
    const f = byFile.get(r.file); if (!f) continue
    const leaf = String(r.ownerName).split(/[:.]/).filter(Boolean).pop() ?? String(r.ownerName)
    const cands = [...(f.get(r.ownerName) ?? []), ...(leaf !== r.ownerName ? f.get(leaf) ?? [] : [])]
      .filter((c) => c.line <= r.line).sort((a, b) => b.line - a.line)
    if (cands.length === 0) continue
    const ok = key(cands[0]!)
    let m = membersByOwnerKey.get(ok); if (!m) membersByOwnerKey.set(ok, (m = new Map()))
    const list = m.get(r.name) ?? (m.set(r.name, []), m.get(r.name)!)
    list.push({ key: key(r), kind: r.kind })
  }
  return { classLikeByName, classLikeByFileAndName: byFile, membersByOwnerKey, superTypesByKey }
}

// ── ONE parse pass, PER-PROJECT key space (the gate's model) ──────────────────────────────────────
const recsByRepo = new Map<string, Rec[]>()
const filesByRepo = new Map<string, Set<string>>()
const declByRepo = new Map<string, Map<string, number>>()
const kindsByRepo = new Map<string, Map<string, Set<string>>>()
type Row = { target: string; file: string; repo: string; line: number | null; source: string; ownerName: string | null; label: string; claim: any; ownFileDeclares: boolean; selfReceiver: boolean }
const rows: Row[] = []
let parsed = 0
let failed = 0
const num = (x: any): number => (typeof x === "number" && Number.isFinite(x) ? x : 0)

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
  const ownerOf = new Map<string, string | null>()
  const symbolsInFile = new Set<string>()
  for (const s of Array.isArray(res?.symbols) ? res.symbols : []) {
    const name = String(s?.name ?? ""); if (!name) continue
    const kind = String(s?.kind ?? "")
    decl.set(name, (decl.get(name) ?? 0) + 1); symbolsInFile.add(name)
    const fqn = (s?.metadata as any)?.fqn
    if (typeof fqn === "string" && fqn && fqn !== name) decl.set(fqn, (decl.get(fqn) ?? 0) + 1)
    let ks = kinds.get(name); if (!ks) kinds.set(name, (ks = new Set())); ks.add(kind)
    const own = typeof s?.ownerName === "string" && s.ownerName.length > 0 ? s.ownerName : null
    ownerOf.set(name, own)
    recs.push({
      file: p.file, name, kind, line: num(s?.range?.startLine), endLine: num(s?.range?.endLine) || num(s?.range?.startLine),
      ownerName: own,
      superTypes: Array.isArray(s?.superTypes) ? s.superTypes.filter((x: any) => typeof x === "string" && x.length > 0) : [],
    })
  }
  for (const rel of Array.isArray(res?.relationships) ? res.relationships : []) {
    const label = String(rel?.type ?? "")
    if (label !== "calls" && label !== "uses") continue
    const target = String(rel?.target ?? ""); if (!target) continue
    const source = String(rel?.source ?? "")
    // THE REAL CLAIM, read by the arbiter's own reader — never null. Dropping it would make every
    // claimed row look like a decline the channel caused, which is how a probe invents a loss.
    const decls = declByRepo.get(p.repo)!
    const ownFileDeclares = symbolsInFile.has(target)
    // THE SELF-RECEIVER SUBSET — the class R137's hypothesis is actually about. `self.m()` is a call
    // on the enclosing type, so the owner channel has the right owner by construction; if the channel
    // cannot bind THESE, the hypothesis is refuted on its own strongest ground.
    const md = (rel as any)?.metadata ?? {}
    // THE SELF / SELF-QUALIFIED SUBSET. The producer already re-spells `self.m()` / `Self::m()` as
    // `<Type>::m` (publishQualifiedCallTargets), so a row that reached the key space QUALIFIED is the
    // row the hypothesis is about; the ones that stayed bare name a receiver nobody here knows.
    const qualifiedTarget = target.includes("::")
    const selfReceiver = qualifiedTarget
    rows.push({ target, file: p.file, repo: p.repo, line: typeof rel?.line_number === "number" ? rel.line_number : null, source, ownerName: ownerOf.get(source) ?? null, label, claim: rule.externalClaimOf(rel), ownFileDeclares, selfReceiver })
  }
}

const poolsFor = (build: (r: Rec[], c: Set<string>) => any, set: Set<string>) => {
  const m = new Map<string, any>()
  for (const [repo, recs] of recsByRepo) m.set(repo, build(recs, set))
  return m
}

type Arm = { name: string; resolved: number; amb: number; unresolved: number; input: number; gained: number; lost: number; declines: Map<string, number> }
const runArm = (name: string, poolsByRepo: Map<string, any> | null, subset: "all" | "self" = "all"): Arm => {
  const a: Arm = { name, resolved: 0, amb: 0, unresolved: 0, input: 0, gained: 0, lost: 0, declines: new Map() }
  for (const r of rows) {
    if (r.label !== "calls") continue
    if (subset === "self" && !r.selfReceiver) continue
    const decl = declByRepo.get(r.repo) ?? new Map()
    const kinds = kindsByRepo.get(r.repo) ?? new Map()
    let ownerChannel: { outcome: "resolved" | "declined" } | undefined
    if (poolsByRepo !== null && r.ownerName !== null) {
      a.input++
      const v = oc.ownerChannelVerdict(poolsByRepo.get(r.repo) ?? oc.EMPTY_OWNER_POOLS, {
        type: r.label, target: r.target, owner: r.ownerName, srcFile: r.file, line: r.line,
      })
      ownerChannel = { outcome: v.outcome }
      if (v.outcome === "declined") a.declines.set(v.reason, (a.declines.get(v.reason) ?? 0) + 1)
    }
    const c = classifyEdge(decl, kinds, r.target, r.claim, undefined, false, r.ownFileDeclares, ownerChannel)
    if (c.outcome === "resolved") a.resolved++
    else if (c.outcome === "ambDeclOnly" || c.outcome === "ambBoth") a.amb++
    else a.unresolved++
    const before = classifyEdge(decl, kinds, r.target, r.claim, undefined, false, r.ownFileDeclares, undefined).outcome
    if (before === "resolved" && c.outcome !== "resolved") a.lost++
    if (before !== "resolved" && c.outcome === "resolved") a.gained++
  }
  return a
}

// ── CONTROLS ──────────────────────────────────────────────────────────────────────────────────────
const controls: Array<{ id: string; question: string; fired: boolean; detail: string }> = []
const synth = (ownerKind: string, ownerName = "Parser", memberName = "parse") => [
  { file: "a.rs", name: ownerName, kind: ownerKind, line: 1, endLine: 40, ownerName: null, superTypes: [] },
  { file: "a.rs", name: memberName, kind: "method", line: 5, endLine: 8, ownerName, superTypes: [] },
] as Rec[]
const vOf = (pools: any, owner = "Parser", target = "parse", file = "a.rs") =>
  oc.ownerChannelVerdict(pools, { type: "calls", target, owner, srcFile: file, line: 6 })

{
  const v = vOf(buildArbiterPools(synth("class"), BASE))
  controls.push({ id: "C1", question: "does a `class` owner bind? (the model is not broken)", fired: v.outcome === "resolved", detail: JSON.stringify(v) })
}
{
  const v = vOf(buildArbiterPools(synth("class"), BASE), "NoSuchType")
  controls.push({ id: "C2", question: "does an ABSENT owner decline `ownerAbsent`? (the probe does not answer yes to everything)", fired: v.reason === "ownerAbsent", detail: JSON.stringify(v) })
}
{
  const dup = [
    { file: "a.rs", name: "Parser", kind: "class", line: 1, endLine: 40, ownerName: null, superTypes: [] },
    { file: "b.rs", name: "Parser", kind: "class", line: 1, endLine: 30, ownerName: null, superTypes: [] },
  ] as Rec[]
  const v = vOf(buildArbiterPools(dup, BASE), "Parser", "parse", "c.rs")
  controls.push({ id: "C3", question: "does an owner naming 2+ class-like declarations decline `ownerAmbiguous` where no in-file identity applies?", fired: v.reason === "ownerAmbiguous", detail: JSON.stringify(v) })
}
{
  const shipped = vOf(buildArbiterPools(synth("struct"), BASE))
  const admitted = vOf(buildArbiterPools(synth("struct"), STRUCT))
  controls.push({ id: "C4", question: "does admitting `struct` turn a synthetic decline into a resolve? (B/C differ by the LIST)", fired: shipped.outcome === "declined" && admitted.outcome === "resolved", detail: `shipped=${JSON.stringify(shipped)} admitted=${JSON.stringify(admitted)}` })
}
{
  const v = vOf(buildArbiterPools(synth("struct"), IMPL))
  controls.push({ id: "C5", question: "does admitting `impl` FAIL to bind a member whose owner is spelled as its TYPE? (D is nil structurally)", fired: v.outcome === "declined", detail: JSON.stringify(v) })
}
{
  // C6 — the GATE arm is live in both directions.
  const decl = new Map([["parse", 1]])
  const kinds = new Map([["parse", new Set(["method"])]])
  const plain = classifyEdge(decl, kinds, "parse", null, undefined, false, undefined, undefined)
  const declined = classifyEdge(decl, kinds, "parse", null, undefined, false, undefined, { outcome: "declined" })
  controls.push({
    id: "C6",
    question: "is the GATE'S OWN classifyEdge live in BOTH directions on a unique name? (resolved with no owner, unresolved when the channel declines)",
    fired: plain.outcome === "resolved" && declined.outcome === "unresolved" && declined.outcome !== plain.outcome,
    detail: `noOwner=${plain.outcome} channelDeclined=${declined.outcome}`,
  })
}

const armsSelf = [
  runArm("A·today (self-receiver only)", null, "self"),
  runArm("B·sealed, arbiter, self", poolsFor(buildArbiterPools, BASE), "self"),
  runArm("C·sealed, arbiter, + struct, self", poolsFor(buildArbiterPools, STRUCT), "self"),
  runArm("E·sealed, store link, self", poolsFor(buildStorePools, BASE), "self"),
  runArm("F·sealed, store link, + struct, self", poolsFor(buildStorePools, STRUCT), "self"),
]
const arms = [
  runArm("A·today (no owner key)", null),
  runArm("B·sealed, arbiter link, as shipped", poolsFor(buildArbiterPools, BASE)),
  runArm("C·sealed, arbiter link, + struct", poolsFor(buildArbiterPools, STRUCT)),
  runArm("D·sealed, arbiter link, + impl", poolsFor(buildArbiterPools, IMPL)),
  runArm("E·sealed, store link, as shipped", poolsFor(buildStorePools, BASE)),
  runArm("F·sealed, store link, + struct", poolsFor(buildStorePools, STRUCT)),
]

// `out` GAINS A KEY AFTER THE LITERAL, so the literal's inferred type is not the whole shape.
// `armsSelf` is appended once the measurement that produces it has run.
//
// The keys READ AFTER CONSTRUCTION are named EXPLICITLY. A bare `Record<string, unknown>` index
// signature would have made `out.rows` resolve through the index to `unknown`, which is how a first
// attempt at this turned one error into three: the widening must cover the late-added key without
// erasing the types of the keys the console output already reads.
const out: {
  population: { files: number; parsed: number; failed: number; repos: number }
  rows: { calls: number }
  callsWithMethodSource: number
  arms: unknown[]
  controls: unknown[]
  armsSelf?: unknown
} = {
  population: { files: wanted.length, parsed, failed, repos: recsByRepo.size },
  rows: { calls: rows.filter((r) => r.label === "calls").length },
  callsWithMethodSource: rows.filter((r) => r.label === "calls" && r.ownerName !== null).length,
  arms: arms.map((a) => ({ arm: a.name, resolved: a.resolved, amb: a.amb, unresolved: a.unresolved, channelInput: a.input, gained: a.gained, lost: a.lost, net: a.gained - a.lost, declines: Object.fromEntries(a.declines) })),
  controls,
}
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 2))

console.log(`population   files=${wanted.length} parsed=${parsed} failed=${failed} repos=${recsByRepo.size}`)
console.log(`rows         calls=${out.rows.calls} · calls whose SOURCE is a method (the channel's input if sealed)=${out.callsWithMethodSource}`)
console.log("")
console.log("arm                                   resolved     amb unresolved  input  GAINED    LOST     NET  [decline reasons]")
for (const a of arms) {
  const d = [...a.declines.entries()].sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k}=${v}`).join(" ")
  console.log(`${a.name.padEnd(37)} ${String(a.resolved).padStart(8)} ${String(a.amb).padStart(7)} ${String(a.unresolved).padStart(10)} ${String(a.input).padStart(6)} ${String(a.gained).padStart(7)} ${String(a.lost).padStart(7)} ${String(a.gained - a.lost).padStart(7)}  ${d}`)
}
console.log("")
console.log(`THE SELF-RECEIVER SUBSET (${rows.filter((r) => r.label === "calls" && r.selfReceiver).length} of ${out.rows.calls} calls) — the class the hypothesis predicts:`)
console.log("arm                                   resolved     amb unresolved  input  GAINED    LOST     NET  [decline reasons]")
for (const a of armsSelf) {
  const d = [...a.declines.entries()].sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k}=${v}`).join(" ")
  console.log(`${a.name.padEnd(37)} ${String(a.resolved).padStart(8)} ${String(a.amb).padStart(7)} ${String(a.unresolved).padStart(10)} ${String(a.input).padStart(6)} ${String(a.gained).padStart(7)} ${String(a.lost).padStart(7)} ${String(a.gained - a.lost).padStart(7)}  ${d}`)
}
console.log("")
out.armsSelf = armsSelf.map((a) => ({ arm: a.name, resolved: a.resolved, amb: a.amb, unresolved: a.unresolved, channelInput: a.input, gained: a.gained, lost: a.lost, net: a.gained - a.lost, declines: Object.fromEntries(a.declines) }))
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 2))
for (const c of controls) console.log(`CONTROL ${c.id} ${c.fired ? "FIRED" : "DID NOT FIRE"} — ${c.question} :: ${c.detail}`)
const ok = controls.every((c) => c.fired)
console.log(ok ? "RESULT controls all fire" : "RESULT a control did not fire — the measurement is not trustworthy")
process.exit(ok ? 0 : 1)
