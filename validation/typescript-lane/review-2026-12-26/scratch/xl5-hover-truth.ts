import { resolve } from "node:path"
process.env.BB_DATA_DIR = resolve(import.meta.dirname, "xl5-tiny/data2")
process.env.BB_NO_AUTO_REFRESH = "1"
const fs = await import("node:fs")
const pid = fs.readdirSync(resolve(import.meta.dirname, "xl5-tiny/data2/projects"))[0]!
const Database = (await import("better-sqlite3")).default
const db = new Database(resolve(import.meta.dirname, "xl5-tiny/data2/projects", pid, "brain.db"), { readonly: true })
const { storedBridgeFactsForSymbol, bridgeSection } = await import("../../../../src/lsp/bridge_facts.ts")
const r = storedBridgeFactsForSymbol(db as any, pid, "x", ["src/index.ts"])
console.log(JSON.stringify({ facts: r.facts.map((f: any) => [f.mechanism, f.role, f.fromKind, f.fromName, f.toName, f.toFile]), links: r.links }, null, 1))
console.log("---section---")
console.log(bridgeSection(r.facts, r.links))
process.exit(0)
