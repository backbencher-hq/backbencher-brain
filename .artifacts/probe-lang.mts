import * as path from "node:path"
import { parseFile } from "../../src/ast/pool-worker"
const files = [
 "<corpus-root>/bb_tests/repositories/dart-sdk/runtime/vm/compiler/assembler/assembler_x64.h",
 "<corpus-root>/bb_tests/repositories/Matrix/inst/include/Matrix/cholmod.h",
 "<corpus-root>/bb_tests/repositories/duckdb/third_party/snappy/snappy.h",
]
for (const f of files) {
  const r: any = await parseFile(f, path.dirname(f), { projectRoot: path.dirname(f) } as any)
  console.log((r.language ?? "?").padEnd(12), f.split("/").pop())
}
