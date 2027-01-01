import { ASTEngine } from "../../../../src/ast/engine"
import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
const proto = `syntax = "proto3";
service UserService {
  rpc GetUser (GetUserRequest) returns (User);
}
message User { string id = 1; }
`
const t: any = await ASTEngine.parseTree("user.proto", proto)
const f = extractBridgeFacts({ language: "protobuf", filePath: "user.proto", content: proto, tree: t.tree })
console.log(JSON.stringify(f.map((x: any) => [x.mechanism, x.role, x.contractKey, x.from?.kind, x.from?.name, x.to?.kind, x.to?.name])))
