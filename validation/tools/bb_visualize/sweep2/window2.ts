import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// Test whether a link to a node OUTSIDE the fetch window is lost. With maxNodes=5
// the window holds 10 symbols; if a returned node's neighbor is at rank 11+ and has
// edges to a returned node, is that edge missing while maxLinks is generous?
const r = await h.bb_visualize({ scope: "module", target: "session", maxNodes: 5, maxLinks: 5000, format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
const s = j.summary, d = j.data
console.log("returned nodes:", d.nodes.length, "links:", d.links.length)
console.log("originalNodes:", s.originalNodes, "originalLinks:", s.originalLinks)
console.log("truncated:", s.truncated, "reason:", s.truncationReason)
console.log("considered.relationshipsBetweenSelectedNodes:", d.considered?.relationshipsBetweenSelectedNodes)
console.log("provenance.linksOmittedWithNodeCut:", d.provenance?.linksOmittedWithNodeCut, "ByBudget:", d.provenance?.linksOmittedByBudget)
