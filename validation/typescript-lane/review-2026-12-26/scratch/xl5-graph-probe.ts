import Database from "better-sqlite3"
const db = new Database(".ts-store-r5/projects/839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9/brain.db", { readonly: true })
process.env.BB_DATA_DIR = ".ts-store-r5"
process.env.BB_NO_AUTO_REFRESH = "1"
const pid = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
const { graphTraversal } = await import("../../../../src/intelligence/graph/graph-engine.ts")
// A symbol in a TS file with an import-path link to a .vue
const sym = db.prepare(`select s.name, f.relative_path from brain_symbol s join brain_file f on f.id=s.file_id where f.relative_path='packages/components/affix/index.ts' limit 3`).all() as any[]
console.log("symbols in affix/index.ts", sym)
const root = sym[0]
const res: any = await graphTraversal(pid, root.name, { direction: "both", maxDepth: 1, includeBridges: true })
console.log("root", root.name, "bridges edge count", res.bridgeEdges?.length, "summary", JSON.stringify(res.summary?.bridgeEdgesExcluded))
const edges = (res.callees ?? []).filter((e: any) => e.relationshipType === "bridge")
console.log("bridge callee edges", JSON.stringify(edges.map((e: any) => ({ from: e.from, to: e.to, mech: e.bridgeMechanism, ep: e.bridgeEndpoint, nodes: { to: res.nodes[e.to]?.name, toFile: res.nodes[e.to]?.file, from: res.nodes[e.from]?.name } })), null, 1))
process.exit(0)
