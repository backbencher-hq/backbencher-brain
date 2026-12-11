import { readFileSync } from "node:fs"
import { deriveVueContainsTruth } from "../../oracles/vue-contains"
import { deriveTypeScriptContainsTruth } from "../../oracles/typescript-contains"
const file = process.argv[2]
const content = readFileSync(file, "utf8")
const { deriveEmbeddedScriptTrees } = await import("../../differential")
const { parseVue } = await import("../vue-mr/harness")
const root = await parseVue(content)
const trees = await deriveEmbeddedScriptTrees(root, content, "vue")
const stem = (file.split("/").pop() ?? "component").replace(/\.[^.]+$/, "")
const vueRows = deriveVueContainsTruth(trees, stem)
const tsRows: any[] = []
for (const st of trees) for (const e of deriveTypeScriptContainsTruth(st) as any[]) tsRows.push(e)
const eng: any = await import("../../../../src/ast/engine")
const res = await eng.ASTEngine.parseFile(file, content) as any
const anRows = (res.relationships ?? []).filter((r: any) => r.type === "contains" || r.type === "Contains")
const key = (r: any) => `${r.from ?? r.source}->${r.target}`
console.log(`FILE ${file}`)
console.log(`  analyzer=${anRows.length} vueOracle=${vueRows.length} tsOracle=${tsRows.length}`)
console.log("  ANALYZER:", anRows.map(key).join(" "))
console.log("  VUE-ORACLE:", vueRows.map(key).join(" "))
console.log("  TS-ORACLE:", tsRows.map(key).join(" "))
