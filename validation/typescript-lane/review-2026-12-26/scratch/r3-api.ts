import { run } from "./probe"
for (const [n, s] of [
  ["fetchArrow", `export const load = async () => fetch("/api/users")`],
  ["fetchFn", `export function load(){ return fetch("/api/users") }`],
  ["axiosGet", `export function load(){ return axios.get("/api/users") }`],
  ["fetchMethod", `class Svc { load(){ return fetch("/api/users") } }`],
  ["taintBasic", `function f(req: any, res: any){ const q = req.body.q; res.send(q) }`],
  ["taintExec", `import { exec } from "child_process"\nfunction f(req: any){ exec(req.body.cmd) }`],
  ["nestjsRoute", `class C { @Get("/x") m(){} }`],
  ["controller", `@Controller("users")\nclass C { @Get(":id") m(){} }`],
  ["decoratorArgFn", `@Component({ selector: "app" })\nclass C {}`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  const syms = res.symbols.filter((x:any)=>x.apiContractPath||x.taintSources||x.taintSinks||x.decorators)
  console.log("=== " + n)
  for (const x of syms) console.log("  ", x.kind, x.name, "api=", x.apiContractPath, "src=", JSON.stringify(x.taintSources), "sink=", JSON.stringify(x.taintSinks), "dec=", JSON.stringify(x.decorators), "meta=", JSON.stringify(x.metadata))
}
