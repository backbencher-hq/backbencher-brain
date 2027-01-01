import { run } from "./probe"
const src = `interface NS { is(x: string): boolean; b(): string }
export function useNS(): NS { return { is: (x) => true, b: () => '' } }
export function f() { const ns = useNS(); return ns.b() }`
const { res } = await run(src, "t.ts")
for (const r of res.relationships as any[]) if (r.type==="calls" && r.target==="b") console.log(JSON.stringify(r.metadata))
