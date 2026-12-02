import { readdirSync, statSync } from "node:fs"
import { join, extname } from "node:path"
import { parseFile } from "/home/ishaq2321/mcp/backbencher-brain/src/ast/pool-worker.ts"
import { writeFileSync } from "node:fs"
const ROOT = "/home/ishaq2321/bb_tests/repositories"
function walk(d: string, out: string[] = []): string[] {
  for (const e of readdirSync(d)) {
    if (e === "node_modules" || e === ".git") continue
    const p = join(d, e); let st; try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p, out); else if (extname(p) === ".vue") out.push(p)
  }
  return out
}
const C: Record<string, number> = {}
const inc = (k: string) => { C[k] = (C[k] ?? 0) + 1 }
const files = walk(ROOT)
let fallback = 0, threw = 0, parseErr = 0
for (const f of files) {
  let r: any
  try { r = await parseFile(f, ROOT) } catch { threw++; continue }
  if (r.fallback === true) fallback++
  if (Array.isArray(r.errors) && r.errors.some((e:any)=>e.severity==="error")) parseErr++
  const src = (await import("node:fs")).readFileSync(f, "utf8")
  // SFC BLOCK presence
  if (/<script\s+setup/.test(src)) inc("file:script-setup")
  else if (/<script/.test(src)) inc("file:script-only")
  if (/<script[^>]*lang=["']tsx/.test(src)) inc("file:script-lang-tsx")
  if (/<template/.test(src)) inc("file:template")
  if (/<style/.test(src)) inc("file:style")
  // MACROS in source
  for (const m of ["defineProps","defineEmits","defineExpose","defineSlots","defineModel","withDefaults","defineOptions","defineAsyncComponent"])
    if (new RegExp("\\b"+m+"\\b").test(src)) inc("src:"+m)
  const syms = r.symbols ?? []
  for (const s of syms) {
    const md = s.metadata ?? {}
    if (md.isProp) inc("sym:prop")
    if (md.isEmit) inc("sym:emit")
    if (md.isPropContract) inc("sym:propContract")
    if (md.isEmitContract) inc("sym:emitContract")
    if (md.isScriptSetupComponent) inc("sym:scriptSetupComponent")
    if (md.isOptionsApi) inc("sym:optionsApi")
    if (md.isVueComponent) inc("sym:vueComponent")
  }
  for (const rel of r.relationships ?? []) {
    const md = rel.metadata ?? {}
    const t = String(rel.type)
    if (t === "renders") { inc("rel:renders"); if (md.isComponentUsage) inc("rel:renders-componentUsage") }
    if (t === "uses" && md.isTemplateExpression) inc("rel:uses-templateExpression")
    if (t === "uses" && md.isTemplateInterpolation) inc("rel:uses-templateInterpolation")
    if (t === "references" && md.isProvideContract) inc("rel:ref-provide")
    if (t === "references" && md.isInjectContract) inc("rel:ref-inject")
    if (t === "references" && md.isPropContract) inc("rel:ref-propContract")
    if (t === "references" && md.isEmitContract) inc("rel:ref-emitContract")
    if (t === "extends" && md.isMixin) inc("rel:extends-mixin")
    if (md.sfcDelegated) inc("rel:sfcDelegated")
  }
}
console.log(`files=${files.length} fallback=${fallback} threw=${threw} parseErr=${parseErr}`)
writeFileSync("/home/ishaq2321/mcp/backbencher-brain/validation/m14/measurements/vue-tmp/surface_counts.json", JSON.stringify({ C, files: files.length, fallback, threw, parseErr }, null, 1))
for (const k of Object.keys(C).sort()) console.log(`  ${k.padEnd(40)} ${C[k]}`)
