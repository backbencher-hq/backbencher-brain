import { run } from "./probe"
for (const [n, src] of [
  ["fetchFn", `async function load(){ return fetch('/api/a') }`],
  ["axiosFn", `async function load(){ return axios.get('/api/b') }`],
] as Array<[string,string]>) {
  const { res } = await run(src, "probe.ts")
  console.log("==", n, JSON.stringify((res.symbols as any[]).map(s=>({name:s.name, api:s.apiContractPath}))), JSON.stringify((res.relationships as any[]).map(r=>({t:r.type, api:r.metadata?.apiContractPath}))))
}
