import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import * as path from "node:path"
const abs = path.join(process.cwd(), ".swtmp/gen.swift")
await getParser("swift")
const r: any = await (parseFile as any)(abs, process.cwd())
console.log("kind        name   owner")
for (const s of r.symbols ?? []) console.log(`${String(s.kind).padEnd(11)} ${String(s.name).padEnd(6)} ${s.ownerName ?? "-"}`)
