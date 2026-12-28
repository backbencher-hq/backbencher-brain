import { ASTEngine } from "../../../../src/ast/engine"
const src = `#[get("/api/users/{id}")]\npub async fn list_items() {}\n`
const t: any = await ASTEngine.parseTree("rust/src/lib.rs", src)
const root = t.tree.rootNode
// find attribute_item
let found = 0
;(function w(n: any) { if (n.type === "attribute_item") found++; for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c) w(c) } })(root)
console.log("attribute_items:", found)
const mod: any = await import("../../../../src/ast/bridge-extract")
try {
  const f = mod.extractBridgeFacts({ language: "rust", filePath: "rust/src/lib.rs", content: src, tree: root })
  console.log("facts:", JSON.stringify(f))
} catch (e: any) { console.log("threw:", e.message) }
