import { readdirSync, readFileSync } from "node:fs"
const DIST = "<corpus-root>/mcp/backbencher-brain/dist"
/** A chunk whose SOURCE declares `async function <name>(` or `function <name>(`. */
export function chunkDefining(name) {
  for (const f of readdirSync(DIST)) {
    if (!f.endsWith(".js")) continue
    const text = readFileSync(DIST + "/" + f, "utf8")
    if (text.includes("function " + name + "(")) return DIST + "/" + f
  }
  throw new Error("no chunk defines " + name)
}
