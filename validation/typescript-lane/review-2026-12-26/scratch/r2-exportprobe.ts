import { run } from "./probe"
for (const src of [
  `declare global { namespace JSX { export interface Element {} } }`,
  `declare module "x" { export interface Foo {} }`,
  `namespace N { export interface Foo {} }`,
  `declare namespace Ns { export interface Foo {} }`,
]) {
  const { res } = await run(src)
  console.log("SRC", src.slice(0, 60))
  console.log("  EXPORTS:", res.exports.map((e:any)=>e.name).join(","), "| SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
}
