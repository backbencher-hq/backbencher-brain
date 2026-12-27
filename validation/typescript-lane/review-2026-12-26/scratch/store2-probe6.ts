import { run, dump } from "./probe"
for (const [n, src] of [
  ["nextRoute", `export async function GET(req: Request) { return new Response('ok') }`],
  ["nest", `import { Controller, Get } from '@nestjs/common'\n@Controller('users')\nexport class UsersController {\n  @Get(':id')\n  findOne() { return 1 }\n}`],
  ["koa", `import Koa from 'koa'\nimport Router from '@koa/router'\nconst router = new Router()\nrouter.get('/api/x', async (ctx) => {})\napp.use(router.routes())`],
  ["superagent", `import request from 'superagent'\nrequest.get('/api/y').then(() => {})`],
  ["gql", `import { gql } from '@apollo/client'\nconst Q = gql\`query Users { users { id } }\``],
] as Array<[string,string]>) {
  const { res } = await run(src, "probe.ts")
  console.log("==", n)
  console.log("  API:", JSON.stringify((res.symbols as any[]).map(s=>({name:s.name,kind:s.kind,api:s.apiContractPath, meta:s.metadata?.apiContractPath})).filter(s=>s.api||s.meta)))
  const d = dump(res)
  for (const r of d.rels.slice(0,20)) console.log("  ", r.type, JSON.stringify(r.from), "->", JSON.stringify(r.to), JSON.stringify(r.meta))
}
