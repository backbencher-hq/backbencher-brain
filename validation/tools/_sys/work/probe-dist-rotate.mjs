// Plain Node (no tsx) driving the BUILT dist through the multi-language path.
// If this OOMs too -> Node 24 + WASM. If it is flat -> tsx is the differentiator.
import { parseForSafety } from "../../../../dist/cli/index.js"
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
console.log("dist parseForSafety:", typeof parseForSafety)
