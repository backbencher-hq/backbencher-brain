const file = process.argv[2]
const { readFileSync } = await import("node:fs")
const content = readFileSync(file, "utf8")
const { deriveEmbeddedScriptTrees } = await import("../../differential")
const { parseVue } = await import("../vue-mr/harness")
const { deriveTypeScriptContainsTruth } = await import("../../oracles/typescript-contains")
const root = await parseVue(content)
const trees = await deriveEmbeddedScriptTrees(root, content, "vue")
for (const st of trees) for (const e of deriveTypeScriptContainsTruth(st) as any[]) console.log(`${e.from ?? e.source} -> ${e.target}`)
