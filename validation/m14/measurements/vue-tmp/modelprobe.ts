import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
const ROOT="/home/ishaq2321/bb_tests/repositories"
const p = ROOT+"/vue-core/packages-private/sfc-playground/src/VersionSelect.vue"
const r:any = await parseFile(p, ROOT)
const props=(r.relationships??[]).filter((x:any)=>x.metadata?.isPropContract).map((x:any)=>x.target)
const emits=(r.relationships??[]).filter((x:any)=>x.metadata?.isEmitContract).map((x:any)=>x.target)
console.log("propContract targets:",JSON.stringify(props))
console.log("emitContract targets:",JSON.stringify(emits))
console.log("has modelValue prop?",props.includes("modelValue"))
console.log("has update:modelValue emit?",emits.includes("update:modelValue")||emits.some((e:any)=>String(e).includes("modelValue")))
const syms=(r.symbols??[]).filter((s:any)=>s.metadata?.isProp||s.metadata?.isEmit).map((s:any)=>`${s.kind}:${s.name}`)
console.log("prop/emit symbols:",JSON.stringify(syms))
