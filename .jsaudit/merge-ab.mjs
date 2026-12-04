// THE MERGE'S +3, NAMED — each analyzer's OWN records through the gate's OWN rule.
//
// WHAT THE PREVIOUS PROBE GOT WRONG, and it is the defect this programme exists to catch: its
// "S1 drop the call-shaped superTypes" arm read a field (`r.callShaped`) that the record it was
// given NEVER CARRIED, so the else-branch returned the full list and the arm did nothing. It
// printed 0 moved for every config, and 0-from-a-branch-that-cannot-fire is not evidence.
//
// SO THIS PROBE HAS NO SWITCHES. There is nothing to toggle: it runs `04475c42d`'s analyzer blob
// over the population to get ITS records and ITS edges, runs HEAD's over the SAME tree to get ITS
// records and ITS edges, and puts each tree's records through `ownerChannelVerdict` for that tree's
// edges. The difference between those two verdict sets IS the merge's movement, by construction.
//
// THE RECORD FIELDS ARE READ FROM THE SYMBOL THE LANE ACTUALLY PUBLISHES — `s.range.endLine` for the
// clamp (W1) and `s.metadata.superTypes` for the call-shaped arm — not from a reconstruction, so a
// mechanism that changes either one is measured rather than assumed.
//
// USAGE: BB_CORPUS_ROOT=… node .jsaudit/merge-ab.mjs [--json=<out>]
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from "node:fs"
import * as path from "node:path"

const ROOT = process.cwd()
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const EXTS = ["js", "mjs", "cjs", "jsx"]
const CAP = 1024 * 1024
const JSON_OUT = process.argv.slice(2).find((a) => a.startsWith("--json="))?.slice("--json=".length) ?? null

const { getParser } = await import(path.join(ROOT, "src/ast/engine.ts"))
const head = await import(path.join(ROOT, "src/ast/real-javascript-analyzer.ts"))
const pre = await import(path.join(ROOT, "src/ast/premerge-js-analyzer.ts"))
const { buildOwnerProjectPools, ownerChannelVerdict } = await import(path.join(ROOT, "script/m14/owner-channel.ts"))

const parser = await getParser("javascript")
const A = new head.RealJavaScriptAnalyzer()   // HEAD
const B = new pre.RealJavaScriptAnalyzerPreMerge() // 04475c42d

/** the record the gate builds per symbol: the range's end line IS what `coversLine` reads. */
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
const rows = []            // every edge whose TWO verdicts disagree
const movementByReason = {} // the reason the HEAD side declined with, for flipped rows
let filesSeen = 0, parsed = 0, failed = 0, ownerEdges = 0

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
    for (const s of (ra.symbols ?? [])) recsA.push(toRec(s, abs))
    for (const s of (rb.symbols ?? [])) recsB.push(toRec(s, abs))
    for (const r of (ra.relationships ?? [])) if ((r.type === "calls" || r.type === "uses") && r.metadata?.owner) edgesA.push(toEdge(r, abs))
    for (const r of (rb.relationships ?? [])) if ((r.type === "calls" || r.type === "uses") && r.metadata?.owner) edgesB.push(toEdge(r, abs))
  }
  if (edgesA.length === 0 && edgesB.length === 0) continue

  const poolsA = buildOwnerProjectPools(recsA), poolsB = buildOwnerProjectPools(recsB)
  // EACH TREE'S EDGES AGAINST EACH TREE'S RECORDS — the gate's own pairing.
  const va = new Map(), vb = new Map()
  for (const e of edgesA) va.set(rowKey(e), ownerChannelVerdict(poolsA, e))
  for (const e of edgesB) vb.set(rowKey(e), ownerChannelVerdict(poolsB, e))
  ownerEdges += edgesB.length

  for (const [k, v] of vb) { if (v.outcome === "resolved") agg.pre.resolved++; else agg.pre.declined++ }
  for (const [k, v] of va) { if (v.outcome === "resolved") agg.head.resolved++; else agg.head.declined++ }

  // THE MOVEMENT: a row present in BOTH trees whose verdict differs. A row present in only one tree
  // is counted separately, because an added/removed row is not a flip and must not be added to one.
  const onlyPre = [], onlyHead = []
  for (const k of vb.keys()) if (!va.has(k)) onlyPre.push(k)
  for (const k of va.keys()) if (!vb.has(k)) onlyHead.push(k)
  for (const [k, v] of vb) {
    const h = va.get(k)
    if (!h) continue
    if ((v.outcome === "resolved") !== (h.outcome === "resolved")) {
      const reason = h.outcome === "resolved" ? "toResolved" : String(h.reason)
      movementByReason[reason] = (movementByReason[reason] ?? 0) + 1
      if (rows.length < 60) rows.push({ repo, row: k, pre: `${v.outcome}/${v.reason}`, head: `${h.outcome}/${h.reason}` })
    }
  }
  if (onlyPre.length || onlyHead.length) {
    movementByReason.__rowsOnlyInPre = (movementByReason.__rowsOnlyInPre ?? 0) + onlyPre.length
    movementByReason.__rowsOnlyInHead = (movementByReason.__rowsOnlyInHead ?? 0) + onlyHead.length
    for (const k of onlyPre.slice(0, 5)) if (rows.length < 60) rows.push({ repo, row: k, pre: "PRESENT", head: "ABSENT" })
    for (const k of onlyHead.slice(0, 5)) if (rows.length < 60) rows.push({ repo, row: k, pre: "ABSENT", head: "PRESENT" })
  }
  console.error(`  … ${repo} — pre ${agg.pre.resolved}/${agg.pre.resolved + agg.pre.declined} · head ${agg.head.resolved}/${agg.head.resolved + agg.head.declined}`)
}

const out = {
  generated: new Date().toISOString(),
  population: { repos: repos.length, filesSeen, parsed, failed, ownerCarryingCallsUses: ownerEdges },
  head: agg.head,
  pre: agg.pre,
  movedResolvedToUnresolved: agg.pre.resolved - agg.head.resolved,
  movementByReason,
  disagreeingRows: rows,
}
console.log(JSON.stringify(out, null, 1))
if (JSON_OUT) { mkdirSync(path.dirname(JSON_OUT), { recursive: true }); writeFileSync(JSON_OUT, JSON.stringify(out, null, 1) + "\n"); console.error(`wrote ${JSON_OUT}`) }
