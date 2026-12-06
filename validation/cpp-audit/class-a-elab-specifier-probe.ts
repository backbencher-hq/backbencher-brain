const { ASTEngine } = await import("../src/ast/engine.ts")
const src = `class Foo { void f() { struct stat st_; } };`
const t = await (ASTEngine as any).getParser("cpp")
const tree = t.parse(src)
const walk = (n: any, d=0) => {
  if (n.type === "struct_specifier") {
    const name = n.childForFieldName("name")
    const body = n.childForFieldName("body")
    console.log(`struct_specifier name=${name ? name.text : "(none)"} hasBody=${!!body} text="${n.text}"`)
  }
  for (let i=0;i<n.childCount;i++) walk(n.child(i), d+1)
}
walk(tree.rootNode)
console.log("\n^ a struct_specifier with NO body and a name is a REFERENCE to an existing type, not a declaration.")
