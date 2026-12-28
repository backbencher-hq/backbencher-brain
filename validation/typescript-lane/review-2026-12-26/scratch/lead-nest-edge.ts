import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const { extractBridgeFacts } = await import("../../../../src/ast/bridge-extract")
const { routeContractKey } = await import("../../../../src/ast/bridge-contract")
for (const [name, src] of [
  ["no-prefix", `@Controller()\nexport class C { @Get('/x') m(){} }\n`],
  ["all", `@Controller('a')\nexport class C { @All() m(){} }\n`],
  ["opt", `@Controller('a')\nexport class C { @Options(':id') m(){} }\n`],
  ["member-call", `@Controller('a')\nexport class C { @Get(':id') m(){} }\n`],
  ["not-export", `@Controller('a')\nclass C { @Get(':id') m(){} }\n`],
] as Array<[string,string]>) {
  const facts = extractBridgeFacts({ language: "typescript", filePath: "x.ts", content: src, tree: p.parse(src).rootNode }) as any[]
  console.log("==", name, facts.map(f=>`${f.role}:${f.contractKey}->${f.to?.name}`).join(" ; "))
}
console.log("routeContractKey ALL:", routeContractKey("ALL", "/a"), "OPTIONS:", routeContractKey("OPTIONS", "/a"))
