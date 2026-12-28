import { ASTEngine } from "../../../../src/ast/engine"
const src = `#[get("/api/users/{id}")]\npub async fn list_items() {}\n`
const t: any = await ASTEngine.parseTree("rust/src/lib.rs", src)
;(function w(n: any, d=0) { console.log("  ".repeat(d)+n.type, JSON.stringify(String(n.text??"").slice(0,40))); for (let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i); if(c) w(c,d+1)} })(t.tree.rootNode)
