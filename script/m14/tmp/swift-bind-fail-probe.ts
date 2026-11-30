// WHY DOES A DECLARED `calls` TARGET FAIL TO BIND? Class B, 812 of 3,732 residual rows (21.8%).
//
// The gate's dump says the target IS declared in the project (a census finds it) yet the name model
// returned `unresolved`. That is not an external-coverage gap and not a collision — it is a wall in
// the bind. This probe prints, for ONE target, every declaration site and every call site, so the
// wall is visible rather than inferred.
import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import { execFileSync } from "node:child_process"
import * as path from "node:path"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const repo = process.argv[2] ?? "alamofire"
const targets = (process.argv[3] ?? "request").split(",")
const dir = path.join(CR, repo)
const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
  .split("\0").filter((f) => f.endsWith(".swift"))

await getParser("swift")
const decls = new Map<string, Array<{ file: string; kind: string; owner: string | null; line: number; vis?: string }>>()
const callSites = new Map<string, Array<{ file: string; line: number; source: string; owner?: string }>>()
for (const t of targets) { decls.set(t, []); callSites.set(t, []) }
for (const rel of files) {
  let r: any
  try { r = await (parseFile as any)(path.join(dir, rel), dir) } catch { continue }
  if (r?.fallback) continue
  for (const s of r.symbols ?? []) {
    const n = String(s?.name ?? "")
    if (decls.has(n)) decls.get(n)!.push({ file: rel, kind: String(s.kind), owner: s.ownerName ?? null, line: s.range?.startLine ?? 0, vis: s.visibility })
  }
  for (const e of r.relationships ?? []) {
    if (String(e?.type) !== "calls") continue
    const n = String(e?.target ?? "")
    if (callSites.has(n)) callSites.get(n)!.push({ file: rel, line: e.line_number ?? 0, source: String(e.source ?? ""), owner: (e.metadata as any)?.owner })
  }
}
for (const t of targets) {
  const d = decls.get(t)!, c = callSites.get(t)!
  console.log(`\n=== ${t} ===  declarations ${d.length} · call sites ${c.length}`)
  console.log("  DECLARED AT:")
  for (const x of d.slice(0, 18)) console.log(`    ${x.file}:${x.line}  kind=${x.kind} owner=${x.owner ?? "-"} vis=${x.vis ?? "-"}`)
  if (d.length > 18) console.log(`    … ${d.length - 18} more`)
  console.log("  CALLED AT:")
  for (const x of c.slice(0, 14)) console.log(`    ${x.file}:${x.line}  source=${x.source} recvOwner=${x.owner ?? "-"}`)
  if (c.length > 14) console.log(`    … ${c.length - 14} more`)
  // THE DIAGNOSTIC THAT MATTERS: does any call site sit in a file that declares it?
  const declFiles = new Set(d.map((x) => x.file))
  const sameFile = c.filter((x) => declFiles.has(x.file)).length
  console.log(`  call sites in a file that DECLARES it: ${sameFile} of ${c.length}`)
}
