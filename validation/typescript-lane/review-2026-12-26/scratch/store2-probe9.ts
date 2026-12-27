import { run } from "./probe"
for (const [n, src, path] of [
  ["nest", `import { Controller, Get } from '@nestjs/common'\n@Controller('users')\nexport class UsersController {\n  @Get(':id')\n  findOne() { return 1 }\n}`, "probe.ts"],
  ["fastify", `const fastify = require('fastify')()\nfastify.get('/api/users/:id', async (req) => {})`, "probe.ts"],
  ["exportDefaultReexport", `export { default } from './lib'`, "probe.ts"],
  ["nextRoute", `export async function GET(req: Request) { return new Response('ok') }`, "app/api/users/route.ts"],
] as Array<[string,string,string?]>) {
  const { res } = await run(src, path!)
  console.log("==", n)
  for (const s of (res.symbols as any[])) if (s.apiContractPath || s.name === "GET" || s.name === "findOne") console.log("  SYM", s.name, s.kind, "api=", s.apiContractPath)
  for (const r of (res.relationships as any[])) if (r.type === "exports") console.log("  EXP", r.target, JSON.stringify(r.metadata))
}
