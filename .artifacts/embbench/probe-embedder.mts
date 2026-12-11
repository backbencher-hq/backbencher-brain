import { resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..")
const { isolateDataDir } = await import(`${ROOT}/test/indexing-lifecycle/harness.ts`)
isolateDataDir("probe-embedder")
const { SemanticEngine } = await import(`${ROOT}/src/brain/semantic/engine.ts`)
const v = await SemanticEngine.embedMany(["Widget component renders the panel", "second text here"], "probe-project")
console.log("vectors:", Array.isArray(v) ? v.length : v, "dim:", Array.isArray(v) && v[0] ? v[0].length : "n/a")
console.log("apiStatus:", JSON.stringify(SemanticEngine.embeddingApiStatus?.() ?? null))
