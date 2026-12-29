import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
const src = `@RestController
@RequestMapping("/api")
class UserController {
  @GetMapping("/users/{id}")
  fun getUser(@PathVariable id: String): String = id
}
`
const p: any = await ASTEngine.parseTree("src/main/kotlin/com/acme/UserController.kt", src)
const facts = extractBridgeFacts({ language: "kotlin", filePath: "src/main/kotlin/com/acme/UserController.kt", content: src, tree: p.tree.rootNode })
console.log(JSON.stringify(facts.map((f: any) => ({ m: f.mechanism, r: f.role, k: f.contractKey, w: f.witness })), null, 1))
