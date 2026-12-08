// Measure the enrichment pass directly on the live store: how many rows does it
// actually write, and how many carry a context sentence afterwards?
import { enrichRelationships } from "../../src/brain/brain-relationship-enrichment"

const projectId = "1d3d57103be91b8f9716d70199fe28a3f39245d9"
const r = await enrichRelationships(projectId)
console.log("enrichRelationships returned:", JSON.stringify(r, null, 2))
