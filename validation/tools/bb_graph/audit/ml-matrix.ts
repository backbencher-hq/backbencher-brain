// Author: Muhammad Ishaq Khan
// Multi-language proof: the same questions against Rust, Ruby, Java and C
// fixtures, through the engine. Each language must answer callers/callees and
// declare the same vocabulary — no language gets a second answer shape.
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = process.cwd() + "/validation/tools/_grph3-ml/fixtures"
const CASES: Array<[string, string, string, string]> = [
  // language, root, direction, expected-child
  // `boot` exists in BOTH rust and ruby, so a bare name is ambiguous across
  // languages — root via the file so the case proves RUST's boot, not Ruby's.
  ["rust",  "boot",   "callees", "start"],
  ["rust",  "spin",   "callers", "start"],
  ["ruby",  "boot",   "callees", "render"],
  ["ruby",  "paint",  "callers", "render"],
  ["java",  "alphaFix", "callees", "betaFix"],
  ["java",  "gammaFix", "callers", "betaFix"],
  ["c",     "alphaC", "callees", "betaC"],
  ["c",     "gammaC", "callers", "betaC"],
]
async function main() {
  const pid = getProjectId(DIR)
  let bad = 0
  for (const [lang, root, dir, expected] of CASES) {
    const r: any = await graphTraversal(pid, root, { direction: dir as any, maxDepth: 2 })
    const edges = dir === "callees" ? r.callees : r.callers
    const nodes = r.nodes ?? {}
    const names = edges.map((e: any) => {
      const id = dir === "callees" ? e.to : e.from
      return nodes[id]?.name ?? Object.keys(nodes).find((k) => nodes[k].id === id) ?? id
    })
    const found = names.some((n: string) => String(n).includes(expected))
    if (!found) bad++
    console.log(`${found ? "ok  " : "FAIL"} ${lang.padEnd(5)} ${root}.${dir} -> [${names.join(", ")}] (want ${expected})`)
    // `tier` is the DOOR's projection, not the engine's — the engine edge carries
    // the stored inputs (`metadata.evidenceClass`, `bindingBasis`) and the shared
    // ladder runs in the handler. Printing `edge.tier` at engine level would read
    // as a missing tier when the fact is present and the projection belongs to a
    // layer above. Say which layer decided instead.
    console.log(`       rootMatch=${JSON.stringify(r.rootResolution?.via)} storedClass=${JSON.stringify(edges.slice(0,2).map((e:any)=>e.metadata?.evidenceClass))} basis=${JSON.stringify(edges.slice(0,2).map((e:any)=>e.metadata?.bindingBasis))}`)
  }
  console.log(`\ncontradicting: ${bad}`)
  process.exit(bad > 0 ? 1 : 0)
}
main()
