import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { ASTEngine } from "../../../../src/ast/engine"
const src = `use std::process::Command;\n#[get("/api/users/{id}")]\npub async fn list_items() {}\npub fn notify() { let _ = reqwest::get("http://service/api/users/1"); Command::new("python3").arg("scripts/tool.py").status(); }\n#[no_mangle]\npub extern "C" fn add_numbers(a: i32, b: i32) -> i32 { a + b }\n`
const t: any = await ASTEngine.parseTree("rust/src/lib.rs", src)
console.log(JSON.stringify(extractBridgeFacts({ language: "rust", filePath: "rust/src/lib.rs", content: src, tree: t.tree.rootNode }).map((f:any)=>({m:f.mechanism,r:f.role,k:f.contractKey,from:f.from?.name,to:f.to?.name}))))
