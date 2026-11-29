// Owner-channel probe: does OWNER_CLASS_LIKE's missing struct/actor/extension
// explain the ownerAbsent declines, on a WHOLE repository's symbol table?
import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import { buildOwnerProjectPools, ownerChannelVerdict, OWNER_CLASS_LIKE } from "../owner-channel"
import { execFileSync } from "node:child_process"
import * as path from "node:path"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const repo = process.argv.find((a) => a.startsWith("--repo="))?.slice(7) ?? "duckdb"
const cap = Number(process.argv.find((a) => a.startsWith("--cap="))?.slice(6) ?? "100000")
const dir = path.join(CR, repo)
const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
  .split("\0").filter((f) => f.endsWith(".swift")).slice(0, cap)

await getParser("swift")
const recs: any[] = []
const edges: any[] = []
const kinds: Record<string, number> = {}
for (const rel of files) {
  let r: any
  try { r = await (parseFile as any)(path.join(dir, rel), dir) } catch { continue }
  if (r?.fallback) continue
  for (const s of r.symbols ?? []) {
    kinds[s.kind] = (kinds[s.kind] ?? 0) + 1
    const sup = Array.isArray(s.superTypes) ? s.superTypes : (Array.isArray(s.metadata?.superTypes) ? s.metadata.superTypes : [])
    recs.push({
      file: rel, name: s.name, kind: s.kind,
      line: s.range?.startLine ?? s.line ?? 0,
      endLine: s.range?.endLine ?? s.range?.startLine ?? 0,
      ownerName: s.ownerName ?? null, superTypes: sup.filter((x: any) => typeof x === "string"),
    })
  }
  for (const e of r.relationships ?? []) {
    const md = e.metadata ?? {}
    if (md.owner && (e.type === "calls" || e.type === "uses")) {
      edges.push({ type: e.type, target: String(e.target), owner: md.owner, srcFile: rel, line: e.line_number ?? null })
    }
  }
}
function run(label: string) {
  const pools = buildOwnerProjectPools(recs as any)
  const reasons: Record<string, number> = {}
  let resolved = 0, declined = 0
  for (const e of edges) {
    const v = ownerChannelVerdict(pools, e as any)
    reasons[`${v.outcome}/${v.reason}`] = (reasons[`${v.outcome}/${v.reason}`] ?? 0) + 1
    if (v.outcome === "resolved") resolved++; else declined++
  }
  return { label, resolved, declined, reasons }
}

// THE FALSIFIER: the SAME data, the SAME model, with Swift's owner kinds added to the
// class-like set. THIS IS A PROBE-ONLY MUTATION — script/m14/owner-channel.ts is a SHARED
// file and is not this lane's to edit. It answers "would extending the set fix it?"
const AS_SHIPPED = run("as shipped ({class,interface,trait,enum})")
const set = new Set(OWNER_CLASS_LIKE)
for (const k of ["struct", "actor", "extension"]) set.add(k)
;(OWNER_CLASS_LIKE as unknown as Set<string>).add("struct")
;(OWNER_CLASS_LIKE as unknown as Set<string>).add("actor")
;(OWNER_CLASS_LIKE as unknown as Set<string>).add("extension")
const EXTENDED = run("with {struct,actor,extension} added")
;(OWNER_CLASS_LIKE as unknown as Set<string>).delete("struct")
;(OWNER_CLASS_LIKE as unknown as Set<string>).delete("actor")
;(OWNER_CLASS_LIKE as unknown as Set<string>).delete("extension")
const ownerKinds = Object.entries(kinds).filter(([k]) => k === "struct" || k === "class" || k === "enum" || k === "actor" || k === "extension" || k === "interface")
console.log(JSON.stringify({
  repo, filesParsed: files.length,
  typeDeclKinds: Object.fromEntries(ownerKinds),
  visibleToOwnerClassLike: Object.fromEntries(ownerKinds.filter(([k]) => OWNER_CLASS_LIKE.has(k))),
  ownerEdges: edges.length,
  asShipped: AS_SHIPPED,
  withSwiftKinds: EXTENDED,
}, null, 2))
