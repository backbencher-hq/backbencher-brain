const { ASTEngine } = await import("../src/ast/engine.ts")
const D = "<corpus-root>/bb_tests/repositories/duckdb"
const f = D + "/third_party/snappy/snappy-internal.h"
const fs = await import("node:fs")
const content = fs.readFileSync(f, "utf8")
const CPP_EXT = ["cpp","cc","cxx","c++","hpp","hxx","hh","h","ipp","inl","cu"]
const C_EXT = ["c","h"]
for (const [label, exts] of [["cpp population", CPP_EXT], ["C population", C_EXT]] as const) {
  const r: any = await ASTEngine.parseFile(f, content, { projectRoot: D, admittedExtensions: exts } as any)
  const rows = (r.relationships ?? []).filter((x: any) => x.type === "part_of" || x.type === "imports")
  console.log(`\n${label} (lang=${r.language}, ext list has .hpp: ${exts.includes("hpp")}):`)
  for (const x of rows) {
    const md = x.metadata ?? {}
    const claim = md.importProjectFile
    console.log(`  ${x.type.padEnd(8)} target=${String(x.target).padEnd(22)} spec=${String(md.specifier ?? "-").padEnd(26)} claim=${claim ? JSON.stringify(claim) : "none"}`)
  }
}
