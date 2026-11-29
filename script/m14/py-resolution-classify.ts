/**
 * PY-RESOLUTION-CLASSIFY — the D3 classifier. It CONSUMES THE GATE'S OWN VERDICTS and never
 * recomputes an outcome.
 *
 * WHY THIS FILE CHANGED SHAPE (2026-10-18). The first version re-implemented the gate's per-edge
 * loop around `classifyEdge`, and the GATE applies MORE than `classifyEdge` does: the owner-channel
 * verdict and the claim/outcome routing live inside `incoming-gate.ts`. Measured at HEAD, that
 * version read resolved 443,833 · ambiguous 549,666 · unresolved 182,456 against the gate's
 * 498,311 / 462,840 / 214,804 on the SAME population (extOK and ext? agreed exactly, which is what
 * made the divergence easy to miss). A classifier that cannot reproduce the outcome model cannot
 * classify the refused population, so its committed cause census (unresolved 167,139) is SUPERSEDED
 * and must not be quoted.
 *
 * WHAT IT DOES NOW: takes the gate's `--dump` output (one TSV row per NON-resolved outcome:
 * `label · outcome · target · srcFile:line · claimKind`), reads TABLE 1 from the same log, and
 * attributes a CAUSE to every dumped row by joining it to the analyzer's own emitted edge (same
 * file/line/label/target) and reading `metadata.reasonCode` / module / target shape. The join is a
 * multiset match; misses are counted and must be zero. The OUTCOME is the gate's, always.
 *
 * HARD CONTROLS (exit 3 on any drift — a control that cannot fail proves nothing):
 *   A. per label: dump count(unresolved|amb*|externalUnverified|externalVerified|externalRefuted)
 *      equals the corresponding TABLE 1 column (the dump holds EVERY outcome except literal
 *      "resolved", so `externalVerified` == extOK and total dumped rows == edges − resolved).
 *   B. per label: resolved+amb+unresolved+extOK+ext?+extFAIL == edges; column sums == the printed
 *      TOTAL row.
 *   C. every dumped row receives exactly one named cause; join misses == 0; unclassified == 0;
 *      claim buckets equal the gate's own columns:
 *        claim-verified == extOK · claim-unverifiable == ext? · claim-REFUTED == extFAIL
 *        claim-reported-ambiguous == reported (not charged) · non-claim rows == amb(decl)+
 *        unresolved − reported · claim+non-claim == dumped rows.
 *
 * Usage:
 *   bun run script/m14/py-resolution-classify.ts --dump .tmp-lead/py-armA-dump.txt --out x.json
 *   (`--gate-log` is accepted as an alias for the same log; non-`DUMP` lines are ignored except
 *    TABLE 1.)
 * Exit: 0 = controls pass and closure holds; 3 = instrument drift.
 */
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../src/ast/engine"
import { RealPythonAnalyzer } from "../../src/ast/real-python-analyzer"

const ROOT = process.cwd()
const argv = process.argv.slice(2)
const argOf = (flag: string): string | undefined => {
  const i = argv.indexOf(flag)
  return i >= 0 ? argv[i + 1] : undefined
}
const LOG = argOf("--dump") ?? argOf("--gate-log")
const OUT = argOf("--out")
if (!LOG) {
  console.error("usage: bun run script/m14/py-resolution-classify.ts --dump <gate log produced with --dump> [--out json]")
  process.exit(2)
}
const raw = readFileSync(LOG, "utf8")
// THE NUL BYTE IS PART OF THE SPELLING, NOT NOISE. A binding-family target is written
// `<callable>\u0000<binding>` (the gate's own convention), so stripping NULs from the log rewrote
// exactly the 13,046 rows the cause-join then could not match — and control C reported it as "found NO
// analyzer edge" rather than as the corruption it was.
const text = raw

// ── TABLE 1 ─────────────────────────────────────────────────────────────────────────────────
type Row = {
  edges: number; resolved: number; collRes: number; ambDecl: number; ambKind: number
  unresolved: number; extOK: number; extUnv: number; extFail: number
  /** THE BINDING FAMILY (bindOK / bind? / bindFAIL) plus the declared causes. Added 2026-11-27: the
   *  dump gained `bindingVerified` when the `importedBinding` claim went live (13,046 rows on this
   *  population), and without these fields every one of them counted as `unknown outcome`, so the
   *  classifier exited 3 and reported a broken DUMP instead of a broken CLASSIFIER. */
  bindOK: number; bindUnv: number; bindFail: number; causeOK: number; causeFail: number
}
const table = new Map<string, Row>()
const tableOrder: string[] = []
let totalRow: Row | null = null
for (const line of text.split("\n")) {
  const m = line.match(
    /^([a-z_]+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/,
  )
  if (!m) continue
  const label = m[1]!
  if (!["calls","uses","contains","imports","references","exports","extends","implements","overrides","instantiates","decorates","renders","mixes_in","part_of"].includes(label)) continue
  const r: Row = {
    edges: +m[2]!, resolved: +m[3]!, collRes: +m[4]!, ambDecl: +m[5]!, ambKind: +m[6]!,
    unresolved: +m[7]!, extOK: +m[8]!, extUnv: +m[9]!, extFail: +m[10]!,
    bindOK: +m[11]!, bindUnv: +m[12]!, bindFail: +m[13]!, causeOK: +m[14]!, causeFail: +m[15]!,
  }
  if (!table.has(label)) tableOrder.push(label)
  table.set(label, r)
}
for (const line of text.split("\n")) {
  const m = line.match(/^TOTAL\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/)
  if (m) { totalRow = { edges:+m[1]!,resolved:+m[2]!,collRes:+m[3]!,ambDecl:+m[4]!,ambKind:+m[5]!,unresolved:+m[6]!,extOK:+m[7]!,extUnv:+m[8]!,extFail:+m[9]!,bindOK:+m[10]!,bindUnv:+m[11]!,bindFail:+m[12]!,causeOK:+m[13]!,causeFail:+m[14]! }; break }
}
if (table.size === 0 || totalRow === null) {
  console.error("CONTROL FAILED: TABLE 1 (or its TOTAL row) not found in the gate log — this must be a --dump run of the gate")
  process.exit(3)
}

// ── DUMP ROWS ───────────────────────────────────────────────────────────────────────────────
type DumpRow = { label: string; outcome: string; target: string; file: string; line: number; claim: string }
const rows: DumpRow[] = []
for (const line of text.split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const parts = line.split("\t")
  if (parts.length < 6) continue
  const spec = parts[4] ?? ""
  const colon = spec.lastIndexOf(":")
  const file = colon > 0 ? spec.slice(0, colon) : spec
  const lineNo = colon > 0 ? Number(spec.slice(colon + 1)) : 0
  rows.push({ label: parts[1]!, outcome: parts[2]!, target: parts[3]!, file, line: Number.isFinite(lineNo) ? lineNo : 0, claim: parts[5] ?? "-" })
}

// ── CONTROL A/B ─────────────────────────────────────────────────────────────────────────────
const problems: string[] = []
type DumpCounts = { amb: number; unres: number; extUnv: number; extFail: number; extOk: number; bind: number; bindUnv: number; bindFail: number }
const EMPTY_COUNTS: DumpCounts = { amb: 0, unres: 0, extUnv: 0, extFail: 0, extOk: 0, bind: 0, bindUnv: 0, bindFail: 0 }
const perLabelDump = new Map<string, DumpCounts>()
for (const r of rows) {
  let d = perLabelDump.get(r.label)
  if (!d) { d = { ...EMPTY_COUNTS }; perLabelDump.set(r.label, d) }
  if (r.outcome === "unresolved") d.unres++
  else if (r.outcome.startsWith("amb")) d.amb++
  else if (r.outcome === "externalUnverified") d.extUnv++
  else if (r.outcome === "externalRefuted") d.extFail++
  else if (r.outcome === "externalVerified") d.extOk++
  // THE BINDING FAMILY IS AN OUTCOME, NOT AN ANOMALY — see the note on the Row type.
  else if (r.outcome === "bindingVerified") d.bind++
  else if (r.outcome === "bindingUnverified") d.bindUnv++
  else if (r.outcome === "bindingRefuted") d.bindFail++
  else problems.push(`unknown outcome "${r.outcome}" on ${r.label} ${r.file}:${r.line}`)
}
for (const [label, row] of table) {
  const d = perLabelDump.get(label) ?? { ...EMPTY_COUNTS }
  if (d.amb !== row.ambDecl) problems.push(`CONTROL A: ${label} dump amb=${d.amb} != TABLE amb=${row.ambDecl}`)
  if (d.unres !== row.unresolved) problems.push(`CONTROL A: ${label} dump unresolved=${d.unres} != TABLE unresolved=${row.unresolved}`)
  if (d.extUnv !== row.extUnv) problems.push(`CONTROL A: ${label} dump ext?=${d.extUnv} != TABLE ext?=${row.extUnv}`)
  if (d.extFail !== row.extFail) problems.push(`CONTROL A: ${label} dump extFAIL=${d.extFail} != TABLE extFAIL=${row.extFail}`)
  if (d.extOk !== row.extOK) problems.push(`CONTROL A: ${label} dump externalVerified=${d.extOk} != TABLE extOK=${row.extOK}`)
  if (d.bind !== row.bindOK) problems.push(`CONTROL A: ${label} dump bindOK=${d.bind} != TABLE bindOK=${row.bindOK}`)
  if (d.bindUnv !== row.bindUnv) problems.push(`CONTROL A: ${label} dump bind?=${d.bindUnv} != TABLE bind?=${row.bindUnv}`)
  if (d.bindFail !== row.bindFail) problems.push(`CONTROL A: ${label} dump bindFAIL=${d.bindFail} != TABLE bindFAIL=${row.bindFail}`)
  // THE GATE'S OWN CLOSURE FORMULA, copied rather than re-derived: every TABLE 1 column except the
  // derived ones (collRes, ambKind) sums to `edges`, declared causes included.
  const sum = row.resolved + row.ambDecl + row.unresolved + row.bindOK + row.bindUnv + row.bindFail +
    row.extOK + row.extUnv + row.extFail + row.causeOK + row.causeFail
  if (sum !== row.edges) problems.push(`CONTROL B: ${label} closure ${sum} != edges ${row.edges}`)
}
const colSum = (k: keyof Row) => [...table.values()].reduce((a, r) => a + (r[k] as number), 0)
for (const k of ["edges","resolved","collRes","ambDecl","ambKind","unresolved","extOK","extUnv","extFail","bindOK","bindUnv","bindFail","causeOK","causeFail"] as const) {
  if (colSum(k) !== (totalRow[k] as number)) problems.push(`CONTROL B: column ${k} sum ${colSum(k)} != TOTAL ${totalRow[k]}`)
}
if (problems.length > 0) {
  console.error("CONTROL FAILED (exit 3) — the dump and the TABLE are not the same run/scope:")
  for (const p of problems.slice(0, 25)) console.error("  " + p)
  process.exit(3)
}

// ── CAUSE ATTRIBUTION: join dump rows to the analyzer's own edges (metadata only) ──────────
const BUILTINS: Set<string> = (() => {
  try {
    const out = execFileSync("python3", ["-c", "import builtins, json; print(json.dumps(sorted(dir(builtins))))"], { encoding: "utf8", timeout: 10_000 })
    return new Set<string>(JSON.parse(out))
  } catch { return new Set<string>() }
})()
const DYNAMIC = new Set(["dispatch-on-receiver", "dispatch-on-parameter", "member-read", "first-parent-guess"])
type Meta = Record<string, any>
const wanted = new Map<string, number>() // file -> count of dump rows
for (const r of rows) wanted.set(r.file, (wanted.get(r.file) ?? 0) + 1)
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
// ONE POOL ROOT FOR THE JOIN, deliberately: the join needs the analyzer's METADATA (reasonCode,
// module, claim keys) per emitted edge, which is a per-file fact — it does NOT need production's
// resolution scope (the outcomes come from the dump, never from this parse). Passing each file's
// repo spawns and disposes a worker pool per repository (~40-60 s each at fleet load), which made
// the first run's join dominate the wall time. A single root keeps one pool alive for the walk.
const POOL_ROOT = CR
/** Multiset of analyzer edges per dump join key, built only for files that have dumped rows. */
const edgePool = new Map<string, Meta[]>()
const key = (label: string, file: string, line: number, target: string) => `${label}\u0000${file}\u0000${line}\u0000${target}`
let parsed = 0
let parseFailed = 0
// THE JOIN PARSES DIRECTLY, IN PROCESS, with ONE parser and the production analyzer — the same
// analyzer the gate runs, so the metadata is the same; the pool is not needed because nothing here
// is resolved or scoped (outcomes come from the dump). A pool call per file spawned a worker pool
// per repository (~40-60 s each) and dominated wall time for no information.
const parser = await ASTEngine.getParser("python")
const analyzer = new RealPythonAnalyzer()
for (const file of wanted.keys()) {
  let r: any
  try {
    const content = readFileSync(file, "utf8")
    const tree = (parser as any).parse(content)
    if (!tree) { parseFailed++; continue }
    r = analyzer.analyze(tree.rootNode, content, file)
    parsed++
  } catch { parseFailed++; continue }
  if (!r) { parseFailed++; continue }
  for (const rel of Array.isArray(r.relationships) ? r.relationships : []) {
    const label = String(rel?.type ?? rel?.relationshipType ?? "")
    if (!table.has(label)) continue
    const line = Number(rel?.line_number ?? 0)
    const k = key(label, file, line, String(rel?.target ?? ""))
    const arr = edgePool.get(k) ?? (edgePool.set(k, []) ? edgePool.get(k)! : [])
    arr.push((rel?.metadata ?? {}) as Meta)
  }
}

const baseName = (p: string): string => p.split("/").pop() ?? p
const moduleOf = (target: string, md: Meta): string => {
  const colon = target.lastIndexOf(":")
  if (typeof md.module === "string" && md.module.length > 0) return md.module
  if (colon > 0) return target.slice(0, colon)
  return target.endsWith(":*") ? target.slice(0, -2) : target
}
const claimClass = (kind: string, outcome: string): string => {
  if (outcome === "externalVerified") return `claim-verified:${kind}`
  if (outcome === "externalUnverified") return `claim-unverifiable:${kind}`
  if (outcome.startsWith("amb")) return `claim-reported-ambiguous:${kind}`
  if (outcome === "externalRefuted") return `claim-REFUTED:${kind}`
  // THE BINDING FAMILY IS A CLAIM FAMILY OF ITS OWN. The gate counts it in bindOK / bind? / bindFAIL,
  // never in the ext columns, and a claimed-ambiguous row keeps its ambiguity — so the class names
  // mirror that split instead of falling into the catch-all.
  if (outcome === "bindingVerified") return `claim-binding:${kind}`
  if (outcome === "bindingUnverified") return `claim-bindingUnverifiable:${kind}`
  if (outcome === "bindingRefuted") return `claim-bindingREFUTED:${kind}`
  return `claim:${kind}:${outcome}`
}
const causeOf = (row: DumpRow, md: Meta): string => {
  // THE DUMP'S claimKind IS THE GATE'S OWN READING and is authoritative. A join can land on a
  // RESOLVED sibling with the same (label,line,target) that carries claim metadata the gate did
  // not read (claims are read only where the target names nothing), so the metadata claim keys are
  // NOT consulted here — that inversion would turn a claimless refusal into a claim class.
  if (row.claim !== "-") return claimClass(row.claim, row.outcome)
  const rc = String(md?.reasonCode ?? "")
  if (row.label === "imports") {
    const mod = moduleOf(row.target, md)
    if (mod.startsWith(".")) return "imports-relative"
    return "imports-module-item"
  }
  if (row.label === "exports") return "declared:export-residual"
  if (row.label === "decorates") {
    // The extFAIL fix (3072d4061) made DOTTED decorator targets CLAIMLESS BY DESIGN: the target is
    // a written chain and the arbiter reads its owner as the MODULE ROOT, which any same-named
    // project symbol refutes. So the claimless decorates rows are a NAMED class, not an absence:
    // `claimless-dotted` is the retired-claim cost, `claimless-bare` is a bare name the project
    // does not answer and no import binds.
    if (row.outcome.startsWith("amb")) return "decorates:claimless-ambiguous"
    return row.target.includes(".") ? "decorates:claimless-dotted" : "decorates:claimless-bare"
  }
  if (row.label === "contains") return `contains:${rc || "none"}`
  if (row.label === "extends") return rc ? `extends:${rc}` : "extends:third-party-base"
  if (row.label === "implements") return rc ? `implements:${rc}` : "implements:proof-refused"
  if (DYNAMIC.has(rc)) return `dynamic:${rc}`
  if (rc === "local-callee") return "local-callee-or-binding"
  if (rc === "annotation-type" || rc === "return-annotation" || rc === "instanceof-check" || rc === "local-binding-target" || rc === "inline-type-parameter" || rc === "virtual-registration" || rc === "stdlib-interface-marker") return `other:${rc}`
  if (rc === "external-member-call") return "refused-guard-route"
  const leaf = row.target.includes(":") ? row.target.slice(row.target.lastIndexOf(":") + 1) : row.target.slice(row.target.lastIndexOf(".") + 1)
  if (BUILTINS.has(leaf)) return "builtin-leaf"
  if (rc === "bare-name-callee") return "bare-name-callee"
  if (row.target.includes(":")) return "target:module-item"
  return rc ? `other:${rc}` : "unclassified:no-reason"
}

let joinMiss = 0
let unclassified = 0
type ClassTally = { count: number; samples: string[] }
const classes = new Map<string, ClassTally>() // `${label}|${cause}` -> tally
const perLabelRefused = new Map<string, number>()
for (const row of rows) {
  perLabelRefused.set(row.label, (perLabelRefused.get(row.label) ?? 0) + 1)
  const k = key(row.label, row.file, row.line, row.target)
  const pool = edgePool.get(k)
  let md: Meta = {}
  if (pool && pool.length > 0) md = pool.shift()!
  else joinMiss++
  let cause = causeOf(row, md)
  if (cause.startsWith("unclassified")) unclassified++
  const ck = `${row.label}|${cause}`
  const t = classes.get(ck) ?? { count: 0, samples: [] }
  t.count++
  if (t.samples.length < 3) t.samples.push(`${path.relative(CR, row.file)}:${row.line} ${row.outcome} ${row.target}`)
  classes.set(ck, t)
}
const unverifiableByLabel = new Map<string, number>()
for (const [ck] of classes) {
  const [label, cause] = ck.split("|") as [string, string]
  if (cause.startsWith("claim-unverifiable")) {
    const t = classes.get(ck)!
    unverifiableByLabel.set(label, (unverifiableByLabel.get(label) ?? 0) + t.count)
  }
}

// ── CONTROL C ─────────────────────────────────────────────────────────────────────────────
const cProblems: string[] = []
const refusedTotal = rows.length
const tableRefused = colSum("ambDecl") + colSum("unresolved") + colSum("extUnv") + colSum("extFail") + colSum("extOK") + colSum("bindOK") + colSum("bindUnv") + colSum("bindFail") + colSum("causeOK") + colSum("causeFail")
if (refusedTotal !== tableRefused) cProblems.push(`CONTROL C: dump rows ${refusedTotal} != amb+unresolved+bind+ext+cause ${tableRefused}`)
if (refusedTotal !== totalRow.edges - totalRow.resolved) cProblems.push(`CONTROL C: dump rows ${refusedTotal} != edges-resolved ${totalRow.edges - totalRow.resolved}`)
if (joinMiss !== 0) cProblems.push(`CONTROL C: ${joinMiss} dumped row(s) found NO analyzer edge (join miss — outcomes cannot be attributed)`)
if (unclassified !== 0) cProblems.push(`CONTROL C: ${unclassified} row(s) received no named cause`)
const classSum = [...classes.values()].reduce((a, t) => a + t.count, 0)
if (classSum !== rows.length) cProblems.push(`CONTROL C: cause rows ${classSum} != dump rows ${rows.length}`)
for (const [label, row] of table) {
  const u = unverifiableByLabel.get(label) ?? 0
  if (u !== row.extUnv) cProblems.push(`CONTROL C: ${label} claim-unverifiable rows ${u} != TABLE ext? ${row.extUnv}`)
}
// ── THE LEAD-SPECIFIED CLOSURE IDENTITY ─────────────────────────────────────────────────────
// population == TOTAL - resolved ; sum(label rows) == TOTAL ; claim buckets equal the gate's
// claim columns ; non-claim rows == amb(decl) + unresolved ; join/unclassified 0 or counted.
const bucket = { verified: 0, unverified: 0, refuted: 0, reported: 0, nonClaim: 0, reportedAmb: 0, binding: 0 }
for (const [ck, t] of classes) {
  const [, cause] = ck.split("|") as [string, string]
  if (cause.startsWith("claim-verified")) bucket.verified += t.count
  else if (cause.startsWith("claim-unverifiable")) bucket.unverified += t.count
  else if (cause.startsWith("claim-REFUTED")) bucket.refuted += t.count
  else if (cause.startsWith("claim-binding")) bucket.binding += t.count
  else if (cause.startsWith("claim-reported-ambiguous")) bucket.reported += t.count
  else if (cause.startsWith("claim-reported")) bucket.reported += t.count
  else bucket.nonClaim += t.count
}
const totalExtOK = colSum("extOK")
const totalExtUnv = colSum("extUnv")
const totalExtFail = colSum("extFail")
if (bucket.verified !== totalExtOK) cProblems.push(`CLOSURE: claim-verified rows ${bucket.verified} != TOTAL extOK ${totalExtOK}`)
if (bucket.unverified !== totalExtUnv) cProblems.push(`CLOSURE: claim-unverifiable rows ${bucket.unverified} != TOTAL ext? ${totalExtUnv}`)
if (bucket.refuted !== totalExtFail) cProblems.push(`CLOSURE: claim-REFUTED rows ${bucket.refuted} != TOTAL extFAIL ${totalExtFail}`)
const totalBind = colSum("bindOK") + colSum("bindUnv") + colSum("bindFail")
if (bucket.binding !== totalBind) cProblems.push(`CLOSURE: binding-claim rows ${bucket.binding} != TOTAL bindOK+bind?+bindFAIL ${totalBind}`)
// A CLAIM ON AN AMBIGUOUS ROW IS STILL A CLAIM. The arbiter does not charge it (the row's outcome is
// ambiguous), but the edge carries one — so the partition is three-way and this total must include it,
// exactly as `expectedClaimRows` below already did. Omitting it made the identity fail by the reported
// count on every run and read as a broken dump.
const claimRows = bucket.verified + bucket.unverified + bucket.refuted + bucket.binding + bucket.reported
const reportedRows = bucket.reported
// EVERY dumped row is either claim-carrying (claimKind != "-") or not. Claim-carrying rows are
// the gate's own claim columns PLUS the reported-on-ambiguous class (the arbiter does not charge a
// claim on an ambiguous row, but the row still carries one); non-claim rows are therefore
// amb(decl)+unresolved MINUS that reported class.
const ambPlusUnres = colSum("ambDecl") + colSum("unresolved")
const expectedClaimRows = totalExtOK + totalExtUnv + totalExtFail + reportedRows + totalBind
if (claimRows !== expectedClaimRows) cProblems.push(`CLOSURE: claim rows ${claimRows} != extOK+ext?+extFAIL+bind+reported ${expectedClaimRows}`)
if (bucket.nonClaim !== ambPlusUnres - reportedRows) cProblems.push(`CLOSURE: non-claim rows ${bucket.nonClaim} != amb(decl)+unresolved-reported ${ambPlusUnres - reportedRows}`)
if (claimRows + bucket.nonClaim !== rows.length) cProblems.push(`CLOSURE: claim rows ${claimRows} + non-claim rows ${bucket.nonClaim} != dumped rows ${rows.length}`)

// ── REPORT ──────────────────────────────────────────────────────────────────────────────────
const w = (s: string | number, n: number) => (String(s) + " ".repeat(n)).slice(0, n)
console.log(`py-resolution-classify (D3) — outcomes READ FROM THE GATE'S OWN --dump, causes JOINED to analyzer metadata`)
console.log(`dump/gate log: ${LOG}`)
console.log(`population (TABLE 1 TOTAL): ${totalRow.edges} edges · resolved ${totalRow.resolved} · collRes ${totalRow.collRes} · amb(decl) ${totalRow.ambDecl} · unresolved ${totalRow.unresolved} · extOK ${totalRow.extOK} · ext? ${totalRow.extUnv} · extFAIL ${totalRow.extFail}`)
console.log(`dump rows: ${rows.length} (non-resolved) · files parsed for the join: ${parsed} · parse failures: ${parseFailed}`)
console.log(`\nTABLE 1 CLOSURE — per label: resolved+amb+unresolved+extOK+ext?+extFAIL == edges`)
console.log(`${w("type", 12)}${w("edges", 10)}${w("closed", 8)}${w("resolved", 10)}${w("amb", 10)}${w("unres", 10)}${w("extOK", 9)}${w("ext?", 8)}${w("extFAIL", 8)}${w("refused", 9)}`)
for (const label of tableOrder) {
  const r = table.get(label)!
  const sum = r.resolved + r.ambDecl + r.unresolved + r.extOK + r.extUnv + r.extFail
  console.log(`${w(label, 12)}${w(r.edges, 10)}${w(sum === r.edges ? "yes" : "NO", 8)}${w(r.resolved, 10)}${w(r.ambDecl, 10)}${w(r.unresolved, 10)}${w(r.extOK, 9)}${w(r.extUnv, 8)}${w(r.extFail, 8)}${w(perLabelRefused.get(label) ?? 0, 9)}`)
}
{
  const totalClosed = totalRow.resolved + totalRow.ambDecl + totalRow.unresolved + totalRow.extOK + totalRow.extUnv + totalRow.extFail === totalRow.edges
  console.log(`${w("TOTAL", 12)}${w(totalRow.edges, 10)}${w(totalClosed ? "yes" : "NO", 8)}${w(totalRow.resolved,10)}${w(totalRow.ambDecl,10)}${w(totalRow.unresolved,10)}${w(totalRow.extOK,9)}${w(totalRow.extUnv,8)}${w(totalRow.extFail,8)}${w(refusedTotal,9)}`)
}

console.log(`\nCAUSES OF THE ${refusedTotal} REFUSED ROWS (by label, then count) — every row one named class`)
const byLabel = new Map<string, Array<[string, ClassTally]>>()
for (const [ck, t] of classes) {
  const [label, cause] = ck.split("|") as [string, string]
  const arr = byLabel.get(label) ?? (byLabel.set(label, []) ? byLabel.get(label)! : [])
  arr.push([cause, t])
}
for (const label of tableOrder) {
  const arr = byLabel.get(label)
  if (!arr) continue
  arr.sort((a, b) => b[1].count - a[1].count)
  const total = arr.reduce((a, [, t]) => a + t.count, 0)
  console.log(`\n-- ${label}: ${total} refused`)
  for (const [cause, t] of arr) console.log(`   ${w(cause, 42)}${w(t.count, 8)}${((t.count / total) * 100).toFixed(1)}%`)
}

console.log(`\nPER-LABEL CLAIM BUCKETS (rows, from the dump's own claimKind column)`)
{
  const perLabelBuckets = new Map<string, { verified: number; unverified: number; refuted: number; reported: number; nonClaim: number }>()
  for (const [ck, t] of classes) {
    const [label, cause] = ck.split("|") as [string, string]
    const b = perLabelBuckets.get(label) ?? (perLabelBuckets.set(label, { verified: 0, unverified: 0, refuted: 0, reported: 0, nonClaim: 0 }) ? perLabelBuckets.get(label)! : { verified: 0, unverified: 0, refuted: 0, reported: 0, nonClaim: 0 })
    if (cause.startsWith("claim-verified")) b.verified += t.count
    else if (cause.startsWith("claim-unverifiable")) b.unverified += t.count
    else if (cause.startsWith("claim-REFUTED")) b.refuted += t.count
    else if (cause.startsWith("claim-reported")) b.reported += t.count
    else b.nonClaim += t.count
  }
  console.log(`${w("type", 12)}${w("CLAIM-verified", 16)}${w("CLAIM-unverif", 15)}${w("CLAIM-refuted", 15)}${w("CLAIM-reported", 15)}${w("non-claim", 12)}${w("rows", 9)}`)
  for (const label of tableOrder) {
    const b = perLabelBuckets.get(label)
    if (!b) continue
    const n = b.verified + b.unverified + b.refuted + b.reported + b.nonClaim
    console.log(`${w(label, 12)}${w(b.verified, 16)}${w(b.unverified, 15)}${w(b.refuted, 15)}${w(b.reported, 15)}${w(b.nonClaim, 12)}${w(n, 9)}`)
  }
}

console.log(`\nCLOSURE IDENTITY (Lead-specified)`)
console.log(`  population (TABLE 1 TOTAL)                          ${totalRow.edges}`)
console.log(`  dump rows = population - resolved                   ${rows.length} == ${totalRow.edges - totalRow.resolved} ${rows.length === totalRow.edges - totalRow.resolved ? "OK" : "MISMATCH"}`)
console.log(`  sum(label rows) == population                       ${colSum("edges")} == ${totalRow.edges} ${colSum("edges") === totalRow.edges ? "OK" : "MISMATCH"}`)
console.log(`  CLAIM-externalVerified == extOK                     ${bucket.verified} == ${totalExtOK}`)
console.log(`  CLAIM-externalUnverified == ext?                    ${bucket.unverified} == ${totalExtUnv}`)
console.log(`  CLAIM-externalRefuted == extFAIL                    ${bucket.refuted} == ${totalExtFail}`)
console.log(`  CLAIM-reported-on-ambiguous rows (reported, not charged)  ${reportedRows}`)
console.log(`  claim rows == extOK + ext? + extFAIL + reported      ${claimRows} == ${totalExtOK + totalExtUnv + totalExtFail + reportedRows}`)
console.log(`  non-claim rows == amb(decl)+unresolved-reported      ${bucket.nonClaim} == ${colSum("ambDecl") + colSum("unresolved") - reportedRows}`)
console.log(`  claim rows + non-claim rows == dump rows            ${claimRows} + ${bucket.nonClaim} == ${rows.length}`)
console.log(`  join misses / unclassified (must be 0)              ${joinMiss} / ${unclassified}`)

console.log(`\nCONTROLS`)
console.log(`  A (per-label dump-vs-TABLE: amb · unresolved · ext? · extFAIL · verified=0)   PASS`)
console.log(`  B (per-label closure and column sums vs TOTAL row)                            PASS`)
console.log(`  C (refused rows == amb+unresolved+ext?+extFAIL; join misses=0; unclassified=0; claim-unverifiable == ext?)  ${cProblems.length === 0 ? "PASS" : "FAIL"}`)
for (const p of cProblems.slice(0, 20)) console.log(`      ${p}`)

if (OUT) {
  writeFileSync(OUT, JSON.stringify({
    gateLog: LOG,
    population: totalRow,
    dumpRows: rows.length,
    parsed, parseFailed,
    perLabel: Object.fromEntries(tableOrder.map((l) => [l, { table: table.get(l), refused: perLabelRefused.get(l) ?? 0 }])),
    classes: Object.fromEntries([...classes.entries()].map(([k, t]) => [k, { count: t.count, samples: t.samples }])),
    controls: { a: true, b: true, c: cProblems.length === 0, cProblems },
    joinMiss, unclassified,
  }, null, 2))
  console.log(`\nwrote ${OUT}`)
}
if (cProblems.length > 0) process.exit(3)
console.log(`\nD3 CLOSURE HOLDS at the gate's own outcomes: ${refusedTotal} refused rows = ${closumSafe()} with every row in one named class.`)
function closumSafe(): string {
  return `amb ${colSum("ambDecl")} + unresolved ${colSum("unresolved")} + ext? ${colSum("extUnv")} + extFAIL ${colSum("extFail")} + bindOK ${colSum("bindOK")}`
}
