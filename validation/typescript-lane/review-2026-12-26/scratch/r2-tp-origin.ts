import { run } from "./probe"
for (const [n, s] of [
  ["boxT", `class Box<T> { value: T | null = null }`],
  ["fnT", `function f<T>(v: T): T { return v }`],
  ["ifaceTShadow", `interface T { x: number }\nfunction f<T>(v: T): T { return v }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
}
