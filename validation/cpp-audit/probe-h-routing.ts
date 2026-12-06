const { ASTEngine } = await import("../src/ast/engine.ts")
const cppHeader = `#pragma once
#include <vector>
namespace ns {
class Widget { public: template<class T> T get(); virtual void draw() = 0; };
}
`
const cHeader = `#pragma once
struct point { int x, y; };
void draw_point(struct point p);
`
const lang = (p: string, c: string) => {
  const l = (ASTEngine as any).detectLanguage(p, c)
  console.log(`  detectLanguage(${p}) with content -> ${l}`)
}
console.log("ROUTER, with content (what parseFile actually does):")
lang("x.h", cppHeader); lang("x.h", cHeader); lang("x.h", ""); lang("x.hpp", cppHeader)

const run = async (p: string, c: string, label: string) => {
  const r: any = await ASTEngine.parseFile(p, c)
  const kinds = new Set<string>((r.symbols ?? []).map((s: any) => s.kind))
  const types = new Set<string>((r.relationships ?? []).map((s: any) => String(s.type)))
  console.log(`${label}: lang=${r.language ?? "?"} symbols=${(r.symbols??[]).length} kinds=[${[...kinds].join(",")}] types=[${[...types].join(",")}]`)
  const names = (r.symbols ?? []).slice(0,6).map((s:any)=>`${s.name}:${s.kind}`)
  console.log(`    names: ${names.join("  ")}`)
}
console.log("\nWHAT parseFile DELIVERS FOR A .h WITH C++ CONSTRUCTS:")
await run("/tmp/probe_cppish.h", cppHeader, "  cpp-ish .h")
await run("/tmp/probe_c.h", cHeader, "  plain-c .h")
await run("/tmp/probe_cpp.hpp", cppHeader, "  same text as .hpp")
