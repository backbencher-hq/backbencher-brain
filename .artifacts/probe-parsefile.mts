import { parseFile } from "../../src/ast/pool-worker"
const f = "<corpus-root>/bb_tests/repositories/duckdb/third_party/snappy/snappy.h"
const r: any = await parseFile(f, "<corpus-root>/bb_tests/repositories/duckdb", { projectRoot: "<corpus-root>/bb_tests/repositories/duckdb" } as any)
console.log("language:", r.language)
for (const e of (r.relationships ?? []) as any[]) {
  if (String(e.type) !== "part_of" && String(e.type) !== "imports") continue
  if (!String(e.target).includes("snappy_version")) continue
  console.log(JSON.stringify({ type: e.type, target: e.target, md: e.metadata }, null, 2))
}
