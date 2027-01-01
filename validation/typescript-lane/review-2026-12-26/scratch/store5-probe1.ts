import { ASTEngine } from "../../../../src/ast/engine"
async function run(name: string, src: string, file = "probe.ts", ctx: any = {}) {
  const t: any = await ASTEngine.parseTree(file, src)
  const mod: any = await import("../../../../src/ast/real-typescript-analyzer.ts")
  const a = new mod.RealTypeScriptAnalyzer()
  const res = await a.analyze(t.tree.rootNode, src, file, ctx)
  console.log("==", name)
  for (const r of res.relationships) if (r.type === "calls" || r.type === "uses") console.log("  ", r.type, JSON.stringify(r.target), JSON.stringify(r.metadata).slice(0, 260))
}
await run("this method", `class A {\n m(){ this.helper() }\n helper(){}\n}`)
await run("this arrow", `class A {\n m(){ [1].forEach(() => this.helper()) }\n helper(){}\n}`)
await run("this function callback", `class A {\n m(){ [1].forEach(function(){ this.helper() }) }\n helper(){}\n}`)
await run("props typed", `const props = defineProps<{ title: string }>()\nexport function f(){ return props.title }`, "x.ts", {})
await run("type-annotated local", `class B { run(){}\n}\nexport function f(b: B){ b.run() }`)
await run("new local", `class C { go(){}\n}\nexport function f(){ const c = new C(); c.go() }`)
