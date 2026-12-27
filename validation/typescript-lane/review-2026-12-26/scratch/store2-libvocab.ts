import { readFileSync, readdirSync } from "node:fs"
const dir = "node_modules/typescript/lib"
const files = readdirSync(dir).filter(f => /^lib\..*\.d\.ts$/.test(f))
const current = ["lib.dom","lib.es5","lib.es2015.core","lib.es2015.collection","lib.es2015.iterable","lib.es2015.promise","lib.es2015.symbol","lib.es2015.symbol.wellknown","lib.es2015.generator","lib.es2017.object","lib.es2018.promise","lib.es2019.array","lib.es2020.promise","lib.es2021.promise","lib.scripthost"]
const re = /^(?:declare\s+)?(?:interface|type|class|var|function)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm
const all = new Map<string,string>()
for (const f of files) {
  const t = readFileSync(`${dir}/${f}`, "utf8")
  for (const m of t.matchAll(re)) if (!all.has(m[1]!)) all.set(m[1]!, f)
}
const cur = new Map<string,string>()
for (const f of current) {
  const t = readFileSync(`${dir}/${f}.d.ts`, "utf8")
  for (const m of t.matchAll(re)) if (!cur.has(m[1]!)) cur.set(m[1]!, f)
}
const missing = [...all.keys()].filter(n => !cur.has(n))
console.log("all names:", all.size, "current:", cur.size, "missing:", missing.length)
console.log("sample missing:", missing.slice(0,80).join(", "))
const common = ["BigInt","WeakRef","FinalizationRegistry","AggregateError","Disposable","AsyncDisposable","Iterator","AsyncIterator","Intl","SharedArrayBuffer","Atomics","WebAssembly","URL","URLSearchParams","AbortController","AbortSignal","Request","Response","Headers","FormData","Blob","File","Event","EventTarget","CustomEvent","MessageChannel","MessagePort","BroadcastChannel","performance","console","setTimeout","clearTimeout","setInterval","clearInterval","queueMicrotask","structuredClone","atob","btoa","fetch","crypto","TextEncoder","TextDecoder","ReadableStream","WritableStream","TransformStream","CompressionStream","Nav","Navigator","WheelEvent","node","process","Buffer","scheduler","reportError","isSecureContext","origin","self","globalThis","window","document","Intl","BigInt64Array"]
for (const n of common) {
  if (!cur.has(n)) console.log("MISSING COMMON:", n, "declared in", all.get(n) ?? "(none)")
}
