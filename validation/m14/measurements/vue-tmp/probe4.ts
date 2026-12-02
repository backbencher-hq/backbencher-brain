import { readFileSync } from "node:fs"
const p="/home/ishaq2321/bb_tests/repositories/element-plus/docs/.vitepress/vitepress/components/globals/vp-changelog.vue"
const src=readFileSync(p,"utf8")
for (const ln of [2,5,6]) {
  const idx=src.split("\n").slice(0,ln).join("\n").length+1
  console.log(`line ${ln} starts at index ${idx}: "${src.slice(idx-1,idx+40).replace(/\n/g,'\\n')}"`)
}
const callIdx=src.indexOf("useLocale(changelogLocale)")
console.log("useLocale CALL at index",callIdx)
const impIdx=src.indexOf("import { useLocale }")
console.log("useLocale IMPORT at index",impIdx)
