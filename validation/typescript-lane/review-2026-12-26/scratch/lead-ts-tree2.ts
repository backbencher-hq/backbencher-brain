import * as fs from "fs"
import * as path from "path"
const ROOT = process.cwd()
const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts
await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const L = await (wts.Language ?? wts).load(fs.readFileSync(path.join(ROOT, "wasm/tree-sitter-typescript.wasm")))
const p = new P(); p.setLanguage(L)
const src = `@Controller('users')\nexport class UsersController {\n  @Get(':id')\n  findOne() {}\n}\nconst tool = require('./tool.py')\n`
const tree = p.parse(src)
const walk = (n: any, d=0) => {
  if (n.type === "decorator" || n.type === "class_declaration" || n.type === "method_definition" || n.type === "call_expression" || n.type === "lexical_declaration" || n.type === "variable_declarator") {
    console.log(" ".repeat(d), n.type, "|", n.text.slice(0,50).replace(/\n/g," "), "| children:", n.namedChildCount, "| nameField:", n.childForFieldName?.("name")?.text, "| fnField:", n.childForFieldName?.("function")?.text, "| declField:", n.childForFieldName?.("declaration")?.type, "| valField:", n.childForFieldName?.("value")?.text?.slice(0,30))
  }
  for (let i=0;i<n.namedChildCount;i++) walk(n.namedChild(i), d+1)
}
walk(tree.rootNode)
