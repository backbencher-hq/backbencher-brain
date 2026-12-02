import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const base="/home/ishaq2321/mcp/backbencher-brain/validation/m14/measurements/vue-tmp/fx"
// template refs + dynamic/async + local registration + scoped slots
const cases: Record<string,string> = {
 "refs.vue": `<script setup lang="ts">
import { ref } from 'vue'
const el = ref<HTMLElement>()
const comp = ref()
</script>
<template><div ref="el" /><Child ref="comp" /></template>`,
 "dynamic.vue": `<script setup lang="ts">
import { shallowRef } from 'vue'
const cur = shallowRef('A')
</script>
<template><component :is="cur" /><component is="B" /></template>`,
 "localreg.vue": `<script setup lang="ts">
import Inner from './Inner.vue'
</script>
<template><Inner /></template>`,
 "slots.vue": `<script setup lang="ts">
defineSlots<{ default(): any; named(p: { a: number }): any }>()
</script>
<template><slot /><slot name="named" :a="1" /></template>`,
}
import { writeFileSync } from "node:fs"
for (const [f,src] of Object.entries(cases)) writeFileSync(base+"/"+f, src)
for (const f of Object.keys(cases)) {
  const r:any = await parseFile(base+"/"+f, base)
  const byType:Record<string,string[]>={}
  for (const rel of r.relationships??[]) (byType[rel.type] ??= []).push(rel.target)
  const syms=(r.symbols??[]).map((s:any)=>`${s.kind}:${s.name}`)
  console.log(`\n${f}: syms=[${syms.join(", ")}]`)
  for (const [t,a] of Object.entries(byType)) console.log(`   ${t.padEnd(10)} ${a.length}: ${a.slice(0,10).join(", ")}`)
}
