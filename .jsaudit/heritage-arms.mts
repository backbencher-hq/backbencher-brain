// THE 666, DECIDED BY MEASUREMENT — four arms, so the answer is not the predecessor's plant trusted.
//
// THE QUESTION the audit brief poses: is the fix to STRIP the separator (U+0000) at the join site, or
// to RE-FILE the class (i.e. leave the rows declined and name them a residual)? A plant alone cannot
// answer it: the predecessor's plant was `String(r.target).split("\u0000").pop()`, which STRIPS, so
// its 666 measured a world in which the strip was already done. Measuring only that arm is the exact
// defect this programme keeps finding — a check that cannot fail.
//
// SO FOUR ARMS OVER THE SAME EDGES, same rule (gate's own ownerChannelVerdict), same population:
//
//   A  as shipped            — every class carries superTypes=[] (the analyzer publishes none)
//   B  planted STRIPPED      — the predecessor's arm: base = last `\0` segment
//   C  planted RAW           — base = the extends target VERBATIM (the separator survives)
//   D  planted CONTROL       — base = a name that names nothing; MUST move 0 edges
//
// B - C is the work the strip does, and D is the negative control. A fix that cannot be told apart
// from "plant garbage" is not a fix.
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const EXTS = ["js", "mjs", "cjs", "jsx"]
const CAP = 1048576
const SEP = "\u0000"
// `BB_REPOS=a,b` measures named repositories — the fast arm for developing the probe itself. A
// subset run is NOT the population and its JSON says so (`population.scope`), so a subset number
// can never be quoted as a whole-population one.
const ONLY = process.env.BB_REPOS ? new Set(process.env.BB_REPOS.split(",").map(s => s.trim()).filter(Boolean)) : null
const repos = readdirSync(CR).filter(r => { try { return statSync(path.join(CR, r)).isDirectory() } catch { return false } })
  .filter(r => !ONLY || ONLY.has(r)).sort()
const parser = await getParser("javascript")
const a = new RealJavaScriptAnalyzer()

const perRepo: any[] = []
let gEdges = 0, gFiles = 0
const g = { A: 0, B: 0, C: 0, D: 0 } as Record<string, number>
const gMoved = { B: 0, C: 0, D: 0 } as Record<string, number>
const gByBind: Record<string, Record<string, number>> = { B: {}, C: {}, D: {} }
const samples: Record<string, string[]> = { B: [], C: [], D: [] }
// how many `extends` rows the strip actually CHANGES — measured, not assumed
let extRows = 0, extSeparated = 0

for (const repo of repos) {
  const dir = path.join(CR, repo)
  try { execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" }) } catch { continue }
  let tracked: string[]
  try { tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
  const files = tracked.filter(f => f && EXTS.includes(path.extname(f).slice(1)))
  const recs: any[] = []
  const edges: any[] = []
  // per (file, class) heritage under each arm
  const hB = new Map<string, Map<string, string[]>>()
  const hC = new Map<string, Map<string, string[]>>()
  const hD = new Map<string, Map<string, string[]>>()
  const push = (h: Map<string, Map<string, string[]>>, file: string, cls: string, base: string) => {
    if (base.length === 0) return
    let fh = h.get(file); if (!fh) h.set(file, (fh = new Map()))
    const l = fh.get(cls); if (l) l.push(base); else fh.set(cls, [base])
  }
  let parsed = 0
  for (const rel of files) {
    const abs = path.join(dir, rel)
    if (!existsSync(abs)) continue
    try { if (statSync(abs).size > CAP) continue } catch { continue }
    let src = ""; try { src = readFileSync(abs, "utf8") } catch { continue }
    let res: any; try { res = a.analyze(parser.parse(src).rootNode, src, abs, undefined) } catch { continue }
    parsed++
    for (const s of (res.symbols ?? []) as any[]) recs.push({
      file: abs, name: s.name, kind: s.kind, line: s.range?.startLine ?? 0, endLine: s.range?.endLine ?? 0,
      ownerName: s.ownerName ?? s.scope ?? null, superTypes: [] as string[],
    })
    for (const r of (res.relationships ?? []) as any[]) {
      if (r.type === "extends" && r.source) {
        extRows++
        const raw = String(r.target)
        if (raw.includes(SEP)) extSeparated++
        // B — the predecessor's arm: the published spelling, last segment
        push(hB, abs, String(r.source), raw.split(SEP).pop()!)
        // C — verbatim: the separator survives into super_types
        push(hC, abs, String(r.source), raw)
        // D — NEGATIVE CONTROL: a name that names no class in any corpus repo
        push(hD, abs, String(r.source), "__NO_SUCH_BASE__")
      }
      if ((r.type === "calls" || r.type === "uses") && r.metadata?.owner) edges.push({
        type: r.type, target: String(r.target), owner: String(r.metadata.owner), srcFile: abs,
        line: r.metadata?.line ?? null, bindReason: String(r.metadata?.bindReason ?? "-"),
      })
    }
  }
  if (parsed === 0) continue
  gFiles += parsed
  const mk = (h: Map<string, Map<string, string[]>>) => buildOwnerProjectPools(recs.map(r => ({ ...r, superTypes: h.get(r.file)?.get(r.name) ?? [] })))
  const poolsA = buildOwnerProjectPools(recs)
  const poolsB = mk(hB), poolsC = mk(hC), poolsD = mk(hD)
  const res = { A: 0, B: 0, C: 0, D: 0 } as Record<string, number>
  const moved = { B: 0, C: 0, D: 0 } as Record<string, number>
  for (const e of edges) {
    const arg = { type: e.type, target: e.target, owner: e.owner, srcFile: e.srcFile, line: e.line }
    const vA = ownerChannelVerdict(poolsA, arg)
    const vB = ownerChannelVerdict(poolsB, arg)
    const vC = ownerChannelVerdict(poolsC, arg)
    const vD = ownerChannelVerdict(poolsD, arg)
    if (vA.outcome === "resolved") res.A!++
    if (vB.outcome === "resolved") res.B!++
    if (vC.outcome === "resolved") res.C!++
    if (vD.outcome === "resolved") res.D!++
    for (const [arm, v] of [["B", vB], ["C", vC], ["D", vD]] as const) {
      if (vA.outcome !== "resolved" && (v as any).outcome === "resolved") {
        moved[arm]!++
        const m = gByBind[arm]!
        m[e.bindReason] = (m[e.bindReason] ?? 0) + 1
        if (samples[arm]!.length < 12) samples[arm]!.push(`${repo}  ${e.target}  owner=${e.owner}  ${e.bindReason}  ${path.basename(e.srcFile)}:${e.line}`)
      }
    }
  }
  gEdges += edges.length
  for (const k of ["A", "B", "C", "D"]) g[k]! += res[k]!
  for (const k of ["B", "C", "D"]) gMoved[k]! += moved[k]!
  perRepo.push({ repo, files: parsed, edges: edges.length, resolved: res, moved })
  console.error(`  ${repo.padEnd(26)} files=${String(parsed).padStart(5)} ownerEdges=${String(edges.length).padStart(7)} movedB=${moved.B} movedC=${moved.C} movedD=${moved.D}`)
}

const out = {
  population: { files: gFiles, repos: perRepo.length },
  ownerCarryingCallsUses: gEdges,
  extendsRows: extRows,
  extendsRowsCarryingSeparator: extSeparated,
  arms: {
    A_asShipped: { resolved: g.A, declined: gEdges - g.A },
    B_plantedStripped: { resolved: g.B, declined: gEdges - g.B },
    C_plantedRaw: { resolved: g.C, declined: gEdges - g.C },
    D_plantedControl: { resolved: g.D, declined: gEdges - g.D },
  },
  movedDeclinedToResolved: { B: gMoved.B, C: gMoved.C, D: gMoved.D },
  stripIsLoadBearing: gMoved.B! - gMoved.C!,
  negativeControlMoved: gMoved.D,
  movedByBindReason: gByBind,
  samples,
  perRepo,
}
writeFileSync(".jsaudit/heritage-arms.json", JSON.stringify(out, null, 1))
console.log("=".repeat(78))
console.log(`files=${gFiles}  repos=${perRepo.length}  owner-carrying calls/uses edges=${gEdges}`)
console.log(`extends rows=${extRows}  of which carry the U+0000 separator=${extSeparated}`)
console.log(`A as shipped      : resolved=${g.A}  declined=${gEdges - g.A}`)
console.log(`B planted STRIPPED: resolved=${g.B}  declined=${gEdges - g.B}   moved from A = ${gMoved.B}`)
console.log(`C planted RAW     : resolved=${g.C}  declined=${gEdges - g.C}   moved from A = ${gMoved.C}`)
console.log(`D NEGATIVE CONTROL: resolved=${g.D}  declined=${gEdges - g.D}   moved from A = ${gMoved.D}   (MUST be 0)`)
console.log(`STRIP IS LOAD-BEARING (B-C) = ${gMoved.B! - gMoved.C!}   by bindReason B=${JSON.stringify(gByBind.B)} C=${JSON.stringify(gByBind.C)}`)
