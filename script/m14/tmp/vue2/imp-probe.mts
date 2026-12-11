import { readFileSync } from "node:fs"
const file = process.argv[2]
const content = readFileSync(file, "utf8")
const { deriveEmbeddedScriptTrees } = await import("../../differential")
const { parseVue } = await import("../vue-mr/harness")
const root = await parseVue(content)
const trees = await deriveEmbeddedScriptTrees(root, content, "vue")
const eng: any = await import("../../../../src/ast/engine")
const { RealTypeScriptAnalyzer } = await import("../../../../src/ast/real-typescript-analyzer")
const { RealJavaScriptAnalyzer } = await import("../../../../src/ast/real-javascript-analyzer")
const ts = new RealTypeScriptAnalyzer() as any
const js = new RealJavaScriptAnalyzer() as any
for (const [nm, an] of [["TS", ts], ["JS", js]] as any[]) {
  const r = await an.analyze(trees[0], "", file + ".ts", {})
  const imps = (r.relationships ?? []).filter((x: any) => x.type === "imports")
  console.log(`${nm} delegate imports:`, imps.map((x: any) => `${x.source}->${x.target}`).join(" | "))
}
const res = await eng.ASTEngine.parseFile(file, content) as any
const ai = (res.relationships ?? []).filter((x: any) => x.type === "imports")
const want = ai.filter((x: any) => String(x.target).includes("downloadProject"))
console.log("SFC imports containing downloadProject:", want.map((x: any) => `${x.source}->${x.target} meta=${JSON.stringify({sfcDelegated:x.metadata?.sfcDelegated, sfcLineOffset:x.metadata?.sfcLineOffset})}`).join(" | "))
