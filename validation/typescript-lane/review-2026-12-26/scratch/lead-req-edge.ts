import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { ASTEngine } from "../../../../src/ast/engine"
const cases: Array<[string,string]> = [
  ["fetch-template", `export async function a(id: string){ return fetch(\`/api/users/\${id}\`) }`],
  ["base-url-concat", `const BASE = 'https://x'; export async function b(){ return api.get(BASE + '/api/tasks') }`],
  ["fetch-base-var", `export async function c(){ return fetch(BASE + '/api/x') }`],
  ["axios-instance-var", `const service = axios.create(); export async function d(){ return service.get('/api/y') }`],
  ["member-url", `export async function e(){ return window.fetch('/api/z') }`],
  ["relative-route", `app.get('users'); function h(){}`],
  ["post-body", `export async function f(){ return fetch('/api/p', { method: 'POST' }) }`],
]
for (const [name, src] of cases) {
  const t: any = await ASTEngine.parseTree("x.ts", src)
  const f = extractBridgeFacts({ language: "typescript", filePath: "x.ts", content: src, tree: t.tree.rootNode })
  console.log("==", name, f.map((x:any)=>`${x.mechanism}/${x.role}/${x.contractKey}:${x.from?.name}->${x.to?.name}`).join(" | "))
}
