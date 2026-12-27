import { run } from "./probe"
for (const [n, src] of [
  ["barrelDefaultReexport", `export { default } from './lib'`],
  ["barrelDefaultAs", `export { default as helper } from './lib'`],
  ["barrelStar", `export * from './lib'`],
  ["barrelNamedFromDefault", `export { helper } from './lib'`],
] as Array<[string,string]>) {
  const { res } = await run(src, "probe.ts")
  console.log("==", n)
  for (const r of (res.relationships as any[])) if (r.type === "exports" || r.type === "imports") console.log("  ", r.type, r.target, JSON.stringify(r.metadata))
}
