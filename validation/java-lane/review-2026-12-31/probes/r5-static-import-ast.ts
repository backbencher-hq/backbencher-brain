import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const p: any = await ASTEngine.parseTree("A.java", `package com.acme;
import static com.acme.Util.foo;
import static com.acme.Util.*;
import com.acme.*;
import com.acme.Service;
public class A {}
`)
const root = p.tree.rootNode
const kids = (n: any) => { const out: any[] = []; for (let i = 0; i < (n?.childCount ?? 0); i++) out.push(n.child(i)); return out }
const walk = (n: any, f: (x: any) => void) => { if (!n) return; f(n); for (const c of kids(n)) walk(c, f) }
walk(root, (n) => {
  if (n.type !== "import_declaration") return
  console.log("import:", JSON.stringify(String(n.text)))
  console.log("  children:", kids(n).map((c: any) => `${c.type}${c.isNamed ? "" : "(anon)"}:${JSON.stringify(String(c.text).slice(0, 30))}`).join(" | "))
})
