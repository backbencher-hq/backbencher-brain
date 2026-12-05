const STD = new Set(`algorithm any array atomic barrier bit bitset cassert cctype cerrno cfenv cfloat charconv chrono cinttypes
climits clocale cmath codecvt compare complex concepts condition_variable coroutine csetjmp csignal cstdarg cstddef cstdint
cstdio cstdlib cstring ctgmath ctime cuchar cwchar cwctype deque exception execution expected filesystem flat_map flat_set
format forward_list fstream functional future initializer_list inplace_vector iomanip ios iosfwd iostream istream iterator limits
linalg list locale map mdspan memory memory_resource mutex new numbers numeric optional ostream print queue random ranges ratio
ranges regex scoped_allocator semaphore set shared_mutex source_location span spanstream sstream stack stacktrace stdexcept
stdfloat stop_token streambuf string string_view strstream syncstream system_error thread tuple type_traits typeindex typeinfo
unordered_map unordered_set utility valarray variant vector version`.split(/\s+/).filter(Boolean))
const { ASTEngine } = await import("../src/ast/engine.ts")
const pi = await import("../src/ast/project-index")
const { resolveWasmAsset } = await import("../src/util/wasm")
const fs = await import("node:fs"), path = await import("node:path")
const D = "<corpus-root>/bb_tests/repositories/duckdb"
const files: string[] = []
const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true }) as any[]) {
  if (e.isDirectory()) { if (![".git","node_modules","build"].includes(e.name)) walk(path.join(d,e.name)) }
  else if (e.isFile() && /\.(cpp|hpp|cc|h)$/.test(e.name)) files.push(path.join(d,e.name)) } }
walk(D)
const wasm = resolveWasmAsset("tree-sitter-cpp/tree-sitter-cpp.wasm")
const idx = await pi.buildProjectIndexStreaming(wasm as any, files, pi.CPP_DECLARATION_SPEC, undefined, { complete: true })
const ANGLE = /#include\s*<([A-Za-z0-9_.\/-]+)>/g
let checked=0, retarget=0, retargetStd=0, retargetReal=0
const stdNames: Record<string,number> = {}, realEx: string[] = []
for (const f of files.slice(0,900)) {
  for (const m of fs.readFileSync(f,"utf8").matchAll(ANGLE)) {
    checked++
    const spec = m[1], stem = spec.slice(spec.lastIndexOf("/")+1).replace(/\.[^.]*$/,"")
    const kind = idx.typeKinds.get(stem)
    if (!(kind && ["class","struct","type","enum","union","interface","namespace","module"].includes(String(kind)))) continue
    retarget++
    if (STD.has(stem.toLowerCase())) { retargetStd++; stdNames[stem]=(stdNames[stem]??0)+1 }
    else { retargetReal++; if (realEx.length<6) realEx.push(`${spec} -> ${stem} (${kind})`) }
  }
}
console.log(`angle includes checked: ${checked}`)
console.log(`would-retarget: ${retarget}`)
console.log(`  of those, the stem is a C++ STANDARD header name  -> ${retargetStd}  (FABRICATION)`)
console.log(`  of those, not a standard header name             -> ${retargetReal}`)
console.log("std-name collisions:", JSON.stringify(Object.entries(stdNames).sort((a,b)=>b[1]-a[1]).slice(0,8)))
console.log("non-std examples:", realEx.join(" | ") || "(none)")
