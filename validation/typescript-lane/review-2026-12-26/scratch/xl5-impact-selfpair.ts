import { resolve } from "node:path"
process.env.BB_DATA_DIR = resolve(import.meta.dirname, "xl5-tiny/data")
process.env.BB_NO_AUTO_REFRESH = "1"
const fs = await import("node:fs")
const pid = fs.readdirSync(resolve(import.meta.dirname, "xl5-tiny/data/projects"))[0]!
const { BrainDatabase } = await import("../../../../src/brain/database.ts")
const { computeImpact } = await import("../../../../src/lsp/impact.ts")
const raw: any = await (BrainDatabase as any).getRawInstance(pid, { readonly: true })
const res: any = await computeImpact(raw, pid, "x", {}, "src/index.ts" as any, { includeBridges: true })
console.log(JSON.stringify(res.bridgeDependents, null, 1))
console.log("declaration", JSON.stringify(res.bridgeDeclaration))
process.exit(0)
