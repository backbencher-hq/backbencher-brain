// Do the 95.8% external-named rows reach an answer? The engine has a separate
// UNRESOLVED ARM for them (ext:<name> nodes). Measure both directions.
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/bettercap"
async function main() {
  const pid = getProjectId(DIR)
  for (const sym of ["NewModuleHandler", "NewDiscovery", "NewStringParameter"]) {
    const r: any = await graphTraversal(pid, sym, { maxDepth: 1 })
    const ext = Object.values(r.nodes ?? {}).filter((n: any) => String(n.id).startsWith("ext:") || n.isExternal)
    console.log(`${sym.padEnd(20)} callers=${r.callers.length} callees=${r.callees.length} externalNodes=${ext.length}`)
    if (ext.length) console.log("   sample ext:", JSON.stringify(ext.slice(0, 3)))
  }
  // The OTHER direction: a symbol that is only ever an unresolved CALLER.
  const r: any = await graphTraversal(pid, "NewDiscovery", { direction: "callees", maxDepth: 1 })
  const names = r.callees.map((e: any) => r.nodes?.[e.to]?.name ?? e.to)
  console.log("NewDiscovery callees:", JSON.stringify(names.slice(0, 8)))
  process.exit(0)
}
main()
