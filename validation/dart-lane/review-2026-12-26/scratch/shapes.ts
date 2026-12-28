import * as path from "path"
const ROOT = path.resolve((import.meta as any).dirname ?? path.dirname(Bun?.main ?? process.argv[1] ?? "."), "../../../..")
const { ASTEngine } = await import(path.join(ROOT, "src/ast/engine.ts"))
const parser: any = await ASTEngine.getParser("dart")
function show(n: any, ind = ""): void {
  const field = n.parent ? Object.entries(n.parent.children ? {} : {}) : {}
  console.log(`${ind}${n.type} [${JSON.stringify(n.text.slice(0, 60))}]`)
  for (const c of n.namedChildren) if (c) show(c, ind + "  ")
}
const cases: Array<[string, string]> = [
  ["ann-class", `@deprecated class C {}\n`],
  ["ann-named-ctor", `class C {\n  @deprecated\n  C.named();\n  @deprecated\n  C();\n}\n`],
  ["ann-field", `class C {\n  @deprecated\n  int x = 1;\n}\n`],
  ["old-typedef", `typedef int Num = int;\n`],
  ["new-typedef", `typedef Cb = void Function();\n`],
  ["mixin-application-class", `class A = B with C;\n`],
]
for (const [label, code] of cases) {
  console.log(`\n### ${label}`)
  const t = parser.parse(code)
  show(t.rootNode)
  console.log("hasError:", t.rootNode.hasError)
}
