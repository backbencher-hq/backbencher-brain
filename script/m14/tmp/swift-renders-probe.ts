import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
const f = "validation/m14/fixtures/swift/renders-view-body.swift"
await getParser("swift")
const r: any = await (parseFile as any)(f, "swift")
const rels = r.relationships || []
const rends = rels.filter((x: any) => x.type === "renders")
console.log("renders edges:", rends.length, JSON.stringify(rends.map((x: any) => ({ s: x.source, t: String(x.target), l: x.line_number }))))
const m: Record<string, number> = {}
for (const x of rels) m[x.type] = (m[x.type] || 0) + 1
console.log("type counts:", JSON.stringify(m))
