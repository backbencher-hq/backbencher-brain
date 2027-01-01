import { ASTEngine } from "../../../../src/ast/engine"
import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { pairBridgeFacts } from "../../../../src/ast/bridge-contract"
const proto = `syntax = "proto3";
package users;
service UserService {
  rpc GetUser (GetUserRequest) returns (User);
}
message User { string id = 1; }
`
const go = `package main
func main() {
  conn.Invoke(ctx, "/users.UserService/GetUser", req, rep)
}
`
const p: any = await ASTEngine.parseTree("users.proto", proto)
const g: any = await ASTEngine.parseTree("client.go", go)
const pf = extractBridgeFacts({ language: "protobuf", filePath: "users.proto", content: proto, tree: p.tree })
const gf = extractBridgeFacts({ language: "go", filePath: "client.go", content: go, tree: g.tree })
console.log("proto", JSON.stringify(pf.map((f: any) => [f.mechanism, f.role, f.contractKey, f.from?.name, f.to?.name])))
console.log("go", JSON.stringify(gf.map((f: any) => [f.mechanism, f.role, f.contractKey, f.to?.name])))
const pairs = pairBridgeFacts([...pf.map((f: any, i: number) => ({ id: `p${i}`, language: "protobuf", fact: f })), ...gf.map((f: any, i: number) => ({ id: `g${i}`, language: "go", fact: f }))])
console.log("PAIRS", JSON.stringify(pairs.map((x) => [x.mechanism, x.contractKey, x.defineLanguage, x.requestLanguage])))
