import { parseFile } from "../../../../src/ast/pool-worker"
const f = "<corpus-root>/bb_tests/repositories/terraform/main.go"
const r: any = await parseFile(f, "<corpus-root>/bb_tests/repositories/terraform", { projectRoot: "<corpus-root>/bb_tests/repositories/terraform" } as any)
console.log("keys:", Object.keys(r).join(","))
console.log("imports:", JSON.stringify((r.imports ?? []).slice(0, 4), null, 1))
