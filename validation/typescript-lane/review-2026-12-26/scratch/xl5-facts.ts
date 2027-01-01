import { ASTEngine } from "../../../../src/ast/engine"
import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
const root = "/home/ishaq2321/bb_tests/repositories/element-plus"
for (const rel of [
  "packages/components/anchor/src/anchor-link.vue",
  "packages/components/affix/index.ts",
  "packages/components/affix/src/affix.vue",
  "packages/components/skeleton/src/skeleton.vue",
  "docs/.vitepress/vitepress/components/globals/icons.vue",
  "scripts/gen-version.ts",
  "packages/theme-chalk/src/divider.scss",
]) {
  const { readFileSync } = await import("node:fs")
  const content = readFileSync(root + "/" + rel, "utf8")
  const lang = rel.endsWith(".vue") ? "vue" : rel.endsWith(".scss") ? "scss" : rel.endsWith(".ts") ? "typescript" : "typescript"
  const res: any = await ASTEngine.parseFile(root + "/" + rel, content)
  const fs = (res.bridgeFacts ?? []).filter((f: any) => f.mechanism === "import-path")
  console.log(rel, "\n   facts:", JSON.stringify(fs.map((f: any) => [f.to?.name, f.to?.file, f.sourceLanguage])))
}
