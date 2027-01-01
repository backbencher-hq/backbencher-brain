import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const p: any = await ASTEngine.parseTree("C.java", `package com.acme;
@RestController
public class C {
  @GetMapping({"/a", "/b"})
  public String ab() { return ""; }
  @GetMapping(produces = "application/json")
  public String x() { return ""; }
  @GetMapping("/c")
  public String c() { return ""; }
}
`)
const root = p.tree.rootNode
const kids = (n: any) => { const out: any[] = []; for (let i = 0; i < (n?.namedChildCount ?? 0); i++) out.push(n.namedChild(i)); return out }
const walk = (n: any, f: (x: any) => void) => { if (!n) return; f(n); for (const c of kids(n)) walk(c, f) }
walk(root, (n) => {
  if (n.type !== "annotation") return
  for (const list of kids(n)) {
    if (list.type !== "annotation_argument_list") continue
    console.log(String(n.text).slice(0, 60), "=>", kids(list).map((c: any) => `${c.type}(${String(c.text).slice(0, 30)})`).join(" | "))
  }
})
