import { ASTEngine } from "../../../../src/ast/engine"
const t: any = await ASTEngine.parseTree("x.ts", `const p = new EventEmitter()\nconst events = kafka.producer()\n`)
const walk = (n: any) => {
  if (n.type === "variable_declarator") {
    const named: any[] = []
    for (let i = 0; i < (n.namedChildCount ?? 0); i++) named.push(n.namedChild(i))
    console.log("declarator", JSON.stringify(String(n.text)), "named:", named.map((c: any) => c.type + ":" + String(c.text)))
    const value = named[named.length - 1]
    console.log("  value type", value?.type, "field ctor:", value?.childForFieldName?.("constructor")?.type)
    const kids = value?.type === "new_expression" ? (() => { const a: any[] = []; for (let i = 0; i < value.namedChildCount; i++) a.push(value.namedChild(i)); return a })() : []
    console.log("  new named children", kids.map((c: any) => c.type + ":" + String(c.text)))
  }
  for (let i = 0; i < (n.childCount ?? 0); i++) walk(n.child(i))
}
walk(t.tree.rootNode)
