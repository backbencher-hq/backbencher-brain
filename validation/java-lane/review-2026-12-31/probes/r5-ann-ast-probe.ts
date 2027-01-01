import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const src = `package com.acme;
@RestController
@RequestMapping({"/api", "/v2"})
public class C {
  @GetMapping({"/a", "/b"})
  public String ab() { return ""; }
  @RequestMapping(value = {"/x", "/y"}, method = {RequestMethod.GET, RequestMethod.POST}, produces = "application/json")
  public String xy() { return ""; }
  @PostMapping(value = "/p", produces = "application/json")
  public String p() { return ""; }
}
`
const p: any = await ASTEngine.parseTree("C.java", src)
let count = 0
const walk = (n: any, d: number) => {
  if (count++ > 160) return
  console.log("  ".repeat(d) + n.type + " :: " + String(n.text ?? "").replace(/\n/g, "\\n").slice(0, 90))
  for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), d + 1)
}
walk(p.tree.rootNode, 0)
