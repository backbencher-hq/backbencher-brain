import { readFileSync } from "node:fs"
import { deriveVueContainsTruth } from "../../oracles/vue-contains"
const file = process.argv[2]
const content = readFileSync(file, "utf8")
const { deriveEmbeddedScriptTrees } = await import("../../differential")
const { parseVue } = await import("../vue-mr/harness")
const root = await parseVue(content)
const trees = await deriveEmbeddedScriptTrees(root, content, "vue")
const stem = (file.split("/").pop() ?? "component").replace(/\.[^.]+$/, "")
const rows = deriveVueContainsTruth(trees, stem)
console.log(`${file}: ${rows.length} rows (${trees.length} script trees)`)
for (const r of rows) console.log(`  ${r.from} -> ${r.target}`)
