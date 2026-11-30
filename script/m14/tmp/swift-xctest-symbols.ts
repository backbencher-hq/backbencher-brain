import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import { readFileSync, writeFileSync } from "node:fs"
import * as path from "node:path"
const abs = path.join(process.cwd(), ".swtmp/xct.swift")
writeFileSync("/tmp/xct-probe.swift", readFileSync(abs, "utf8"))
await getParser("swift")
const r: any = await (parseFile as any)("/tmp/xct-probe.swift", "/tmp")
console.log("SYMBOLS:", (r.symbols ?? []).map((s: any) => `${s.kind}:${s.name}`).join(" "))
console.log("CALLS:", (r.relationships ?? []).filter((x: any) => x.type === "calls").map((x: any) => x.target).join(" "))
