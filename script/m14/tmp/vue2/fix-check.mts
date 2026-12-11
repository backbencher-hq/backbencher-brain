const file = process.argv[2]
const { readFileSync } = await import("node:fs")
const content = readFileSync(file, "utf8")
const eng: any = await import("../../../../src/ast/engine")
const { RealTypeScriptAnalyzer } = await import("../../../../src/ast/real-typescript-analyzer")
const { deriveEmbeddedScriptTrees } = await import("../../differential")
const { parseVue } = await import("../vue-mr/harness")
const root = await parseVue(content)
const trees = await deriveEmbeddedScriptTrees(root, content, "vue")
const ts = new RealTypeScriptAnalyzer() as any
const r = await ts.analyze(trees[0], "", "x.ts", {})
console.log("TS delegate imports:", (r.relationships??[]).filter((x:any)=>x.type==="imports").map((x:any)=>`${x.target}`).join(" | "))
const res = await eng.ASTEngine.parseFile(file, content) as any
console.log("SFC imports:", (res.relationships??[]).filter((x:any)=>x.type==="imports").map((x:any)=>`${x.target}`).join(" | "))
