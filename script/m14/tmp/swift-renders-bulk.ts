import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
await getParser("swift")
const dir = "/home/ishaq2321/bb_tests/repositories/ghostty"
const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\0").filter(f=>f.endsWith(".swift"))
let tot=0, emitted=0, noBase=0, hasBase=0, noRender=[]
for (const rel of files) {
  let r: any; try { r = await (parseFile as any)(dir + "/" + rel, dir) } catch { continue }
  const src = readFileSync(dir+"/"+rel,"utf8")
  const n = (src.match(/var body: some View/g) ?? []).length
  if (!n) continue
  tot += n
  const rd = (r.relationships ?? []).filter((x: any) => x.type === "renders")
  emitted += rd.length
  const rel2 = r.relationships ?? []
  if (!rd.length) noRender.push(rel+" (bodies="+n+")")
}
console.log(`ghostty: body sites ${tot} · renders edges ${emitted} · files with bodies and NO renders: ${noRender.length}`)
console.log(noRender.slice(0,8).join("\n"))
