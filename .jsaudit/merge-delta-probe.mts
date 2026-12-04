/**
 * THE MERGE'S +3 — FOUR ARMS, ONE PARSE PASS, WHOLE POPULATION.
 *
 * THE QUESTION. The merged tree's `calls` residual is 3 edge(s) LARGER than the declaration's:
 * resolved 109,723 -> 109,720 and unresolved 278,327 -> 278,330. A residual can grow two ways and
 * they are NOT the same fact: NEW rows the merge started emitting (an edge count change) or EXISTING
 * rows the merge stopped resolving (a resolved -> unresolved FLIP at a constant edge count). This
 * probe distinguishes them by measuring, not by reading the diff.
 *
 * The merge kept TWO arms (R92):
 *   · the CALL-SHAPED heritage arm — `extends Base.extend(M)` publishes the base AND the mixins as
 *     `metadata.superTypes` (HEAD's arm, f70827f92);
 *   · the SEPARATOR arm — a NAMED base publishes the BOUND spelling and `parentByName` strips
 *     U+0000 (the lane's arm, 0c4b9067b).
 * The merged tree also carries the W1 END-LINE CLAMP (69dba55ac), which moves every whole-document
 * symbol's `endLine` down by one, and `ownerChannelVerdict`'s rule 0 asks `coversLine` — so the clamp
 * can move a row's OWNER IDENTITY without touching a single name.
 *
 * THE ARMS, all over the SAME edges, same rule (`ownerChannelVerdict`), per repo:
 *   S0E0  as merged        — call-shaped superTypes KEPT,  endLine CLAMPED (what HEAD publishes)
 *   S1E0  separator arm    — call-shaped superTypes DROPPED, endLine CLAMPED   (the lane branch alone)
 *   S0E1  pre-W1 clamp     — call-shaped superTypes KEPT,  endLine UN-CLAMPED
 *   S1E1  pre-merge        — call-shaped superTypes DROPPED, endLine UN-CLAMPED
 * A config that moves rows is the arm responsible; a config that moves 0 is not evidence about
 * anything and is reported as such.
 *
 * THE UN-CLAMP IS RECOVERABLE FROM THE OUTPUT, and this is the one place the probe meets arithmetic
 * rather than a claim: `real-javascript-analyzer.ts` sets `endColumn = endPosition.column + 1`, and the
 * clamp fires exactly when `endPosition.column === 0` — so a symbol whose stored `endColumn` IS 1 had
 * its end line clamped, and its un-clamped value is `endLine + 1`. No re-parse, no second instrument.
 *
 * THE CALL-SHAPED CLASS IS READ FROM THE GRAMMAR, NOT FROM THE ANALYZER'S OUTPUT, so a class the
 * analyzer published superTypes for cannot be mistaken for one it did not: the probe walks the SAME
 * tree and asks whether the `class_heritage`'s direct named children contain an `identifier` or
 * `member_expression`. When they do not, that clause is call-shaped and the lane's arm published
 * NOTHING for it — which is exactly the state the probe is reconstructing.
 *
 * READ-ONLY over source. Writes one artifact.
 *
 *   bun run .jsaudit/merge-delta-probe.mts [--json=<out>]
 */
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"

// `import.meta.dir` is undefined under tsx (the brief records this: the m14 census instruments are
// meant for BUN). The probe is invoked from the repository root, so cwd IS the root.
const ROOT = process.cwd()
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const EXTS = ["js", "mjs", "cjs", "jsx"]
const CAP = 1024 * 1024
const JSON_OUT = process.argv.slice(2).find((a) => a.startsWith("--json="))?.slice("--json=".length) ?? null

const parser = await getParser("javascript")
const analyzer = new RealJavaScriptAnalyzer()

type Rec = { file: string; name: string; kind: string; line: number; endLine: number; endColumn: number; ownerName: string | null; superTypes: string[] }
type Edge = { type: string; target: string; owner: string; srcFile: string; line: number | null; callShaped: boolean }

/** THE GRAMMAR'S ANSWER: which class names carry a heritage whose direct named child is NOT a name. */
function callShapedClassNames(root: any): Set<string> {
  const out = new Set<string>()
  const stack: any[] = [root]
  while (stack.length) {
    const n = stack.pop()
    if (!n) continue
    if (n.type === "class_declaration" || n.type === "class" || n.type === "class_expression") {
      const name = n.childForFieldName?.("name")?.text ?? ""
      let heritage: any = null
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c && c.type === "class_heritage") { heritage = c; break }
      }
      if (heritage && name) {
        let named = false
        for (let i = 0; i < heritage.namedChildCount; i++) {
          const c = heritage.namedChild(i)
          if (c && (c.type === "identifier" || c.type === "member_expression")) { named = true; break }
        }
        if (!named) out.add(name)
      }
    }
    for (let i = 0; i < n.namedChildCount; i++) {
      const c = n.namedChild(i)
      if (c) stack.push(c)
    }
  }
  return out
}

const CONFIGS = [
  { name: "S0E0", callShaped: true, clamped: true },
  { name: "S1E0", callShaped: false, clamped: true },
  { name: "S0E1", callShaped: true, clamped: false },
  { name: "S1E1", callShaped: false, clamped: false },
] as const

const perConfig: Record<string, { resolved: number; declined: number }> = Object.fromEntries(
  CONFIGS.map((c) => [c.name, { resolved: 0, declined: 0 }]),
)
const rows: Array<{ repo: string; file: string; line: number | null; label: string; target: string; owner: string; verdicts: Record<string, string> }> = []
let parsed = 0, failed = 0, filesSeen = 0, ownerEdges = 0, callShapedClasses = 0, callShapedFiles = 0

const repos = readdirSync(CR).sort().filter((n) => {
  try { return statSync(path.join(CR, n)).isDirectory() } catch { return false }
})

/** ALL FOUR CONFIGS DISAGREE ON A ROW => the row is the merge's. Recorded once. */
function recordVerdicts(repo: string, e: Edge, vs: Record<string, string>): void {
  const seen = new Set(Object.values(vs))
  if (seen.size <= 1) return
  rows.push({ repo, file: path.relative(CR, e.srcFile), line: e.line, label: e.type, target: e.target, owner: e.owner, verdicts: vs })
}

for (const repo of repos) {
  const dir = path.join(CR, repo)
  let tracked: string[] = []
  try {
    tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
  } catch { continue }
  const files = tracked.filter((f) => EXTS.includes(path.extname(f).slice(1).toLowerCase()))
  if (files.length === 0) continue

  const recs: Rec[] = []
  const edges: Edge[] = []
  for (const rel of files) {
    const abs = path.join(dir, rel)
    if (!existsSync(abs)) continue
    try { if (statSync(abs).size > CAP) continue } catch { continue }
    let src = ""
    try { src = readFileSync(abs, "utf8") } catch { continue }
    filesSeen++
    let tree: any
    try { tree = parser.parse(src) } catch { continue }
    const shaped = callShapedClassNames(tree.rootNode)
    if (shaped.size > 0) callShapedFiles++
    callShapedClasses += shaped.size
    let res: any
    try { res = analyzer.analyze(tree.rootNode, src, abs, undefined) } catch { failed++; continue }
    parsed++
    for (const s of (res.symbols ?? []) as any[]) {
      const sup = Array.isArray(s?.metadata?.superTypes) ? (s.metadata.superTypes as string[]) : []
      // THE LANE'S ARM PUBLISHED NOTHING FOR A CALL-SHAPED HERITAGE, so dropping this class's list
      // reconstructs that tree exactly — the entries here can only have come from the call-shaped arm.
      const stripCallShaped = shaped.has(String(s.name)) && s.kind === "class"
      recs.push({
        file: abs, name: String(s.name), kind: String(s.kind),
        line: s.range?.startLine ?? 0, endLine: s.range?.endLine ?? 0, endColumn: s.range?.endColumn ?? 0,
        ownerName: s.ownerName ?? s.scope ?? null, superTypes: stripCallShaped ? [] : sup,
      })
    }
    for (const r of (res.relationships ?? []) as any[]) {
      if ((r.type !== "calls" && r.type !== "uses") || !r.metadata?.owner) continue
      edges.push({ type: String(r.type), target: String(r.target), owner: String(r.metadata.owner), srcFile: abs, line: r.metadata?.line ?? null, callShaped: shaped.has(String(r.metadata.owner)) })
    }
    tree.delete?.()
  }
  if (recs.length === 0 && edges.length === 0) continue
  ownerEdges += edges.length

  for (const cfg of CONFIGS) {
    const built = recs.map((r) => ({
      file: r.file, name: r.name, kind: r.kind, line: r.line,
      // the un-clamp: endColumn === 1 is the clamp's own signature (endPosition.column + 1 with column 0)
      endLine: cfg.clamped ? r.endLine : (r.endColumn === 1 && r.endLine > 0 ? r.endLine + 1 : r.endLine),
      ownerName: r.ownerName,
      superTypes: cfg.callShaped ? r.superTypes : (r.callShaped ? [] : r.superTypes),
    }))
    const pools = buildOwnerProjectPools(built)
    for (const e of edges) {
      const v = ownerChannelVerdict(pools, { type: e.type, target: e.target, owner: e.owner, srcFile: e.srcFile, line: e.line })
      if (v.outcome === "resolved") perConfig[cfg.name]!.resolved++
      else perConfig[cfg.name]!.declined++
    }
  }
  // the per-row attribution is only needed where at least one config disagrees; replay once more
  // over the four pool sets TOGETHER so a row is judged by all four at one site.
  const poolSets = CONFIGS.map((cfg) => ({
    name: cfg.name,
    pools: buildOwnerProjectPools(recs.map((r) => ({
      file: r.file, name: r.name, kind: r.kind, line: r.line,
      endLine: cfg.clamped ? r.endLine : (r.endColumn === 1 && r.endLine > 0 ? r.endLine + 1 : r.endLine),
      ownerName: r.ownerName,
      superTypes: cfg.callShaped ? r.superTypes : (r.callShaped ? [] : r.superTypes),
    }))),
  }))
  for (const e of edges) {
    const vs: Record<string, string> = {}
    for (const ps of poolSets) {
      const v = ownerChannelVerdict(ps.pools, { type: e.type, target: e.target, owner: e.owner, srcFile: e.srcFile, line: e.line })
      vs[ps.name] = v.outcome === "resolved" ? "resolved" : `declined/${v.reason}`
    }
    recordVerdicts(repo, e, vs)
  }
  const done = perConfig.S0E0.resolved + perConfig.S0E0.declined
  if (done % 20000 < edges.length || true) {
    console.error(`  … ${repo} — ${files.length} file(s), S0E0 = ${perConfig.S0E0.resolved} resolved / ${perConfig.S0E0.declined} declined`)
  }
}

const summary = Object.fromEntries(CONFIGS.map((c) => [c.name, perConfig[c.name]!]))
const out = {
  generated: new Date().toISOString(),
  population: { repos: repos.length, filesSeen, parsed, failed, ownerCarryingCallsUses: ownerEdges, callShapedClasses, callShapedFiles },
  configs: summary,
  deltas: {
    callShapedArm: { from: "S1E0", to: "S0E0", resolvedMoved: summary.S0E0.resolved - summary.S1E0.resolved },
    w1Clamp: { from: "S1E1", to: "S1E0", resolvedMoved: summary.S1E0.resolved - summary.S1E1.resolved },
    both: { from: "S1E1", to: "S0E0", resolvedMoved: summary.S0E0.resolved - summary.S1E1.resolved },
  },
  rowsWhereConfigsDisagree: rows,
}
console.log(JSON.stringify(out, null, 1))
if (JSON_OUT) {
  mkdirSync(path.dirname(JSON_OUT), { recursive: true })
  writeFileSync(JSON_OUT, JSON.stringify(out, null, 1) + "\n")
  console.error(`wrote ${JSON_OUT}`)
}
