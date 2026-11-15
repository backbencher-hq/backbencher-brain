import { writeFileSync } from "node:fs"
const ROOT = "<corpus-root>/mcp/backbencher-brain"
writeFileSync(ROOT + "/validation/m13/results/__SHIM_PROBE__.json", "{}")
console.log("probe done")
