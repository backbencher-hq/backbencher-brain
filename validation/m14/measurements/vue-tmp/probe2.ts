import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
const src = readFileSync("/home/ishaq2321/bb_tests/repositories/element-plus/docs/.vitepress/vitepress/components/globals/vp-changelog.vue","utf8")
const script = src.slice(src.indexOf("<script"), src.indexOf("</script>"))
console.log("=== SCRIPT BLOCK (first 700) ===")
console.log(script.slice(0,700))
