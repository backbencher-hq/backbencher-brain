import * as fs from "fs"
import { run } from "./probe"
const R = process.env.HOME + "/bb_tests/repositories/element-plus/"
const files = [
  "packages/components/dialog/src/use-dialog.ts",
  "packages/components/tree-v2/src/types.ts",
  "packages/components/timeline/src/timeline.ts",
  "packages/components/anchor/src/constants.ts",
  "packages/utils/__tests__/vue/size.test.ts",
  "packages/components/message-box/src/messageBox.ts",
]
for (const f of files) {
  const src = fs.readFileSync(R + f, "utf8")
  const { res } = await run(src, f)
  console.log("=== " + f)
  const rels = res.relationships as any[]
  const pick = (re: RegExp) => rels.filter(r => re.test(`${r.source}->${r.target}`)).map(r => `${r.type}:${r.source}->${r.target}${r.metadata?.relationshipType?"("+r.metadata.relationshipType+")":""}${r.metadata?.isTemplateInterpolation?"[T]":""}`)
  console.log("  varPrefix:", pick(/varPrefix/).join(" | "))
  console.log("  TreeOptionProps:", pick(/TreeOptionProps/).join(" | "))
  console.log("  AnchorContext:", pick(/AnchorContext/).join(" | "))
  console.log("  flattedChildren:", pick(/flattedChildren/).join(" | "))
  console.log("  value1/value2/value:", pick(/->(value1|value2|value)$/).join(" | "))
  console.log("  callback:", pick(/callback/).join(" | "))
  console.log("  afterEnter:", pick(/afterEnter/).join(" | "))
  console.log("  MESSAGE_BOX:", pick(/MESSAGE_BOX/).join(" | "))
}
