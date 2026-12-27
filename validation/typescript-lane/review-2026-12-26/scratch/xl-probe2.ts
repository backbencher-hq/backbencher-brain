import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { ASTEngine } from "../../../../src/ast/engine"
async function facts(name: string, src: string, filePath = "src/a.ts", lang = "typescript") {
  const t: any = await ASTEngine.parseTree(filePath, src)
  const f = extractBridgeFacts({ language: lang, filePath, content: src, tree: t.tree.rootNode })
  console.log("==", name, JSON.stringify(f.map((x: any) => ({ m: x.mechanism, r: x.role, k: x.contractKey, from: x.from?.name, to: x.to?.name, cert: x.certainty }))))
}
await facts("nest empty controller", `@Controller()\nexport class Health {\n @Get('health')\n health(){}\n}`, "src/h.controller.ts")
await facts("nest no slash prefix", `@Controller('api')\nexport class U {\n @Get('users')\n u(){}\n}`, "src/u.controller.ts")
await facts("nest v2 prefix", `@Controller({ path: 'users', version: '1' })\nexport class U {\n @Get(':id')\n findOne(){}\n}`, "src/u.controller.ts")
await facts("nest multiple decorators", `@Controller('u')\n@UseGuards(A)\nexport class U {\n @Get('x')\n @UseGuards(B)\n x(){}\n}`, "src/u.controller.ts")
await facts("napi package require", `const { add } = require('addon')\nadd(1,2)`, "src/a.ts")
await facts("napi .node with bind", `const addon = require('bindings')('addon.node')\naddon.add(1)`, "src/a.ts")
