import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const base = "/home/ishaq2321/mcp/backbencher-brain/validation/m14/measurements/vue-tmp/fx2"
import { mkdirSync, writeFileSync } from "node:fs"
mkdirSync(base, { recursive: true })
// one file per builtin, in BOTH spellings, each with a unique capitalised control
const builtins = ["component","transition","transition-group","keep-alive","teleport","suspense"]
for (const b of builtins) {
  const pascal = b.split("-").map(s=>s[0].toUpperCase()+s.slice(1)).join("")
  const lower = `<${b}><RealChild /></${b}>`
  const upper = `<${pascal}><RealChild /></${pascal}>`
  writeFileSync(`${base}/${b}.vue`, `<script setup lang="ts">\nimport RealChild from './RealChild.vue'\n</script>\n<template>\n  ${lower}\n  ${upper}\n</template>\n`)
}
for (const b of builtins) {
  const r: any = await parseFile(`${base}/${b}.vue`, base)
  const renders = (r.relationships ?? []).filter((x:any)=>x.type==="renders").map((x:any)=>x.target)
  console.log(`${b.padEnd(18)} renders = [${renders.join(", ")}]`)
}
