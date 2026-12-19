// Plain Node (NO tsx), importing the BUILT artifact. Isolates "Node 24 + WASM"
// from "tsx + WASM".
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
const mod = await import("../../../../dist/cli/index.js")
console.log("dist imported; exported keys:", Object.keys(mod).length)
console.log(`start rss=${rss()}MB`)
