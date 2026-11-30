import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
await getParser("swift")
const dir = "/home/ishaq2321/bb_tests/repositories/ghostty"
const r: any = await (parseFile as any)(dir+"/macos/Sources/Features/About/CyclingIconView.swift", dir)
for (const s of (r.symbols??[])) {
  console.log(`${s.kind.padEnd(10)} ${String(s.name).padEnd(22)} owner=${s.ownerName??"-"} bases=${JSON.stringify((s.metadata&&s.metadata.baseTypes)||s.metadata?.bases||s.baseTypes||null)}`)
}
