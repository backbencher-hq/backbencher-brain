import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
await getParser("swift")
for (const f of [
  "validation/m14/fixtures/swift/external-override.swift",
  "validation/m14/fixtures/swift/init-delegation.swift",
]) {
  const r: any = await (parseFile as any)(f, "/tmp")
  const ov = (r.relationships || []).filter((x: any) => x.type === "overrides")
  console.log(f.split("/").pop(), "->", ov.length, "overrides")
  for (const e of ov) console.log("   src=", e.source, " tgt=", JSON.stringify(String(e.target)), " md=", JSON.stringify(e.metadata))
}
