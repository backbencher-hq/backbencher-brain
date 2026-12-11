// Direct timing of executeEdit phases against a real index (read-only for dryRun).
import { executeEdit } from "<corpus-root>/mcp/backbencher-brain/dist/chunk-JPO5GXVV.js"
const root = "<corpus-root>/SampleApp"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const req = { mode: "update", symbolName: "dispose", filePath: "_dev/m95_3000_visual_matrix.dart", lineStart: 167, newContent: "void dispose() {}", dryRun: true }
// warm-up (also excluded)
const t0 = performance.now()
try { await executeEdit(root, projectId, req) } catch (e) { console.log("warmup err", e.message) }
const warm = performance.now() - t0
console.log("warm-up ms", warm.toFixed(0))
for (let i = 0; i < 3; i++) {
  const a = performance.now()
  try { await executeEdit(root, projectId, req) } catch (e) { console.log("err", e.message) }
  console.log("run", i, "ms", (performance.now() - a).toFixed(0))
}
