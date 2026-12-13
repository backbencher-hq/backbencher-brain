import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// THE SEGMENT-VS-SUBSTRING TRAP. `out` is a default exclude segment. 17 files in
// this corpus contain "out" as a SUBSTRING without it being a path segment
// (routing/update_darwin.go, routing/route.go, ...). If the filter matched by
// substring, those would be wrongly excluded. Measure whether they survive.
const r = await h.bb_visualize({ scope: "project", excludePatterns: ["out"], maxNodes: 2000, maxLinks: 5000, format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
const files = new Set((j.data.nodes ?? []).map((n: any) => n.filePath))
const substringOnly = [...files].filter((f: any) => String(f).includes("out") && !String(f).split("/").includes("out"))
const realSegment = [...files].filter((f: any) => String(f).split("/").includes("out"))
console.log("excluded:", JSON.stringify(j.data.excluded))
console.log("returned nodes:", (j.data.nodes ?? []).length)
console.log("files containing 'out' as SUBSTRING only, still returned:", substringOnly.length, JSON.stringify(substringOnly.slice(0, 6)))
console.log("files with 'out' as a REAL SEGMENT, wrongly returned:", realSegment.length, JSON.stringify(realSegment.slice(0, 4)))
