// TS-C5-003 probe: graph/impact bridge traversal for a SELF-PAIR import link.
// Expected: the bridge edge connects the symb in file A to the target file B's
// symbol; the counterpart is the target (B), not the importer (A) again.
import { resolve } from "node:path"
process.env.BB_DATA_DIR = resolve(import.meta.dirname, "xl5-tiny/data")
process.env.BB_NO_AUTO_REFRESH = "1"
const fs = await import("node:fs")
const pid = fs.readdirSync(resolve(import.meta.dirname, "xl5-tiny/data/projects"))[0]!
const { graphTraversal } = await import("../../../../src/intelligence/graph/graph-engine.ts")
const res: any = await graphTraversal(pid, "x", { direction: "both", maxDepth: 1, includeBridges: true })
const edges = [...(res.callers ?? []), ...(res.callees ?? [])].filter((e: any) => e.relationshipType === "bridge")
console.log(JSON.stringify(edges.map((e: any) => ({
  from: e.from, to: e.to,
  fromNode: res.nodes[e.from]?.name + "@" + res.nodes[e.from]?.file,
  toNode: res.nodes[e.to]?.name + "@" + res.nodes[e.to]?.file,
  ep: e.bridgeEndpoint,
})), null, 1))
process.exit(0)
