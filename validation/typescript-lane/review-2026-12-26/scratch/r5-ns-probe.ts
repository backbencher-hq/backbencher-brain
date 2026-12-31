import { run } from "./probe"
const src = `import { useNamespace } from './use-namespace'
export function useIt() {
  const ns = useNamespace('button')
  return ns.is('disabled') && ns.b() && ns.e('x')
}
`
const { res } = await run(src, "t.ts")
for (const r of res.relationships as any[]) if (r.type==="calls") console.log(r.source,"->",r.target, JSON.stringify(r.metadata??{}).slice(0,140))
