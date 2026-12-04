// THE 3-EDGE GAP, ATTRIBUTED BY THE GATE'S OWN RULE — and the previous probe's "before" arm was
// THE WRONG BLOB.
//
// WHAT WAS WRONG. `.jsaudit/merge-ab.mjs` compared HEAD against `04475c42d`'s analyzer, which is the
// MERGE'S BRANCH PARENT. The declaration's 553,977 was measured by `.jsaudit/solo-verify.out` at
// 2026-12-03 16:04:56 — and the merge landed at 16:13:12. So the arm the declaration measured is the
// MAINLINE parent `2c14eec40` (16:00:56), not the branch parent. `04475c42d` and `2c14eec40` are two
// DIFFERENT analyzer blobs (969484a8… vs 6f11c80a…), so the probe priced the gap against a blob that
// never produced the 553,977. That is why it accounted for 1 of 3 and stopped.
//
// WHAT THIS DOES. Both blobs run over the SAME tree, each tree's records through the gate's OWN
// `buildOwnerProjectPools`/`ownerChannelVerdict`, and every owner-carrying calls/uses edge counted
// PER-EDGE (not deduped) so the totals are comparable to the gate's own `owner channel: 47455` line.
//
// THE NEGATIVE CONTROL. `--plant` re-runs the mainline arm with a deliberate mutation of the very
// mechanism under test (the published heritage spelling). If the probe cannot see a planted change,
// its silence about the unplanted rows is not evidence.
//
// USAGE: BB_CORPUS_ROOT=… bun .jsaudit/gap3-ab.mjs [--json=<out>] [--plant]
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from "node:fs"
import * as path from "node:path"

const ROOT = process.cwd()
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const EXTS = ["js", "mjs", "cjs", "jsx"]
const CAP = 1024 * 1024
const JSON_OUT = process.argv.slice(2).find((a) => a.startsWith("--json="))?.slice("--json=".length) ?? null
const PLANT = process.argv.includes("--plant")

const { getParser } = await import(path.join(ROOT, "src/ast/engine.ts"))
const head = await import(path.join(ROOT, "src/ast/real-javascript-analyzer.ts"))
const mainline = await import(path.join(ROOT, ".jsaudit/mainline-js-analyzer.ts"))
const { buildOwnerProjectPools, ownerChannelVerdict } = await import(path.join(ROOT, "script/m14/owner-channel.ts"))

const parser = await getParser("javascript")
const A = new head.RealJavaScriptAnalyzer()               // HEAD (9c83ffbfc…)
const B = new mainline.RealJavaScriptAnalyzerMainline()   // 2c14eec40 — THE ARM THE DECLARATION MEASURED

// The gate's own record shape (incoming-gate.ts:1700-1734). `endLine` is what `coversLine` reads.
const toRec = (s, abs) => ({
  file: abs,
  name: String(s.name),
  kind: String(s.kind),
  line: s.range?.startLine ?? 0,
  endLine: s.range?.endLine ?? 0,
  ownerName: s.ownerName ?? s.scope ?? null,
  superTypes: Array.isArray(s?.metadata?.superTypes) ? s.metadata.superTypes : [],
})
const toEdge = (r, abs) => ({
  type: String(r.type), target: String(r.target), owner: String(r.metadata?.owner ?? ""), srcFile: abs,
  line: r.metadata?.line ?? r.line ?? null,
})
const rowKey = (e) => `${e.type}\t${e.target}\t${e.owner}\t${e.line}`

const repos = readdirSync(CR).sort().filter((n) => {
  try { return statSync(path.join(CR, n)).isDirectory() } catch { return false }
})

const agg = { head: { resolved: 0, declined: 0 }, pre: { resolved: 0, declined: 0 } }
const reasonsHead = {}, reasonsPre = {}
const rows = []
let filesSeen = 0, parsed = 0, failed = 0, ownerEdges = 0

// THE PLANTED ARM mutates the mechanism under test: HEAD's published heritage spelling is rewritten
// to the BARE base name (dropping the binding separator a function-scoped class publishes). If the
// probe is blind to that, every "0 moved" below is worthless.
const plantRec = (r) => (PLANT
  ? { ...r, superTypes: r.superTypes.map((s) => String(s).split("\u0000").pop()) }
  : r)

for (const repo of repos) {
  const dir = path.join(CR, repo)
  let tracked = []
  try { tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
  const files = tracked.filter((f) => EXTS.includes(path.extname(f).slice(1).toLowerCase()))
  if (files.length === 0) continue

  const recsA = [], recsB = [], edgesA = [], edgesB = []
  for (const rel of files) {
    const abs = path.join(dir, rel)
    if (!existsSync(abs)) continue
    try { if (statSync(abs).size > CAP) continue } catch { continue }
    let src = ""
    try { src = readFileSync(abs, "utf8") } catch { continue }
    filesSeen++
    let tree
    try { tree = parser.parse(src) } catch { continue }
    let ra, rb
    try { ra = A.analyze(tree.rootNode, src, abs, undefined) } catch { failed++; tree.delete?.(); continue }
    try { rb = B.analyze(tree.rootNode, src, abs, undefined) } catch { failed++; tree.delete?.(); continue }
    parsed++
    tree.delete?.()
    for (const s of (ra.symbols ?? [])) recsA.push(plantRec(toRec(s, abs)))
    for (const s of (rb.symbols ?? [])) recsB.push(toRec(s, abs))
    for (const r of (ra.relationships ?? [])) if ((r.type === "calls" || r.type === "uses") && r.metadata?.owner) edgesA.push(toEdge(r, abs))
    for (const r of (rb.relationships ?? [])) if ((r.type === "calls" || r.type === "uses") && r.metadata?.owner) edgesB.push(toEdge(r, abs))
  }
  if (edgesA.length === 0 && edgesB.length === 0) continue

  const poolsA = buildOwnerProjectPools(recsA), poolsB = buildOwnerProjectPools(recsB)
  // EACH TREE'S EDGES AGAINST EACH TREE'S RECORDS — the gate's own pairing.
  // PER-EDGE, NOT DEDUPED: the gate counts every edge (`ownerRows++`), so a deduped map would be a
  // number about a different question than the 47,455 the gate prints.
  const va = new Map(), vb = new Map()
  for (const e of edgesA) va.set(rowKey(e), ownerChannelVerdict(poolsA, e))
  for (const e of edgesB) vb.set(rowKey(e), ownerChannelVerdict(poolsB, e))
  ownerEdges += edgesB.length

  for (const v of vb.values()) { if (v.outcome === "resolved") agg.pre.resolved++; else agg.pre.declined++; reasonsPre[v.reason] = (reasonsPre[v.reason] ?? 0) + 1 }
  for (const v of va.values()) { if (v.outcome === "resolved") agg.head.resolved++; else agg.head.declined++; reasonsHead[v.reason] = (reasonsHead[v.reason] ?? 0) + 1 }

  // THE MOVEMENT: a row present in BOTH trees whose verdict differs.
  for (const [k, v] of vb) {
    const h = va.get(k)
    if (!h) continue
    if ((v.outcome === "resolved") !== (h.outcome === "resolved")) {
      rows.push({ repo, row: k, pre: `${v.outcome}/${v.reason}`, head: `${h.outcome}/${h.reason}` })
    }
  }
}

const out = {
  generated: new Date().toISOString(),
  plantedArm: PLANT,
  population: { repos: repos.length, filesSeen, parsed, failed, ownerCarryingCallsUses: ownerEdges },
  head: agg.head,
  pre: agg.pre,
  movedResolvedToUnresolved: agg.pre.resolved - agg.head.resolved,
  reasonsPre, reasonsHead,
  disagreeingRows: rows,
}
console.log(JSON.stringify(out, null, 1))
if (JSON_OUT) { mkdirSync(path.dirname(JSON_OUT), { recursive: true }); writeFileSync(JSON_OUT, JSON.stringify(out, null, 1) + "\n"); console.error(`wrote ${JSON_OUT}`) }
