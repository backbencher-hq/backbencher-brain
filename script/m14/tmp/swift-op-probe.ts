import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import { writeFileSync, readFileSync } from "node:fs"
import * as path from "node:path"
writeFileSync("/tmp/op.swift", readFileSync(path.join(process.cwd(),".swtmp/op.swift"),"utf8"))
await getParser("swift")
const r: any = await (parseFile as any)("/tmp/op.swift", "/tmp")
for (const s of r.symbols ?? []) console.log(`${String(s.kind).padEnd(12)} name=${JSON.stringify(s.name)} owner=${s.ownerName??"-"}`)
