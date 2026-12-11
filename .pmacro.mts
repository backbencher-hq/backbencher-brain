import { RealErlangAnalyzer } from "./src/ast/real-erlang-analyzer"
import { getParser } from "./src/ast/engine"
// MODULE / ?MODULE is a preprocessor macro that ALWAYS expands to the enclosing module.
const cases: [string,string][] = [
  ["?MODULE",        `-module(mymod).\nf() -> ?MODULE:f().`],
  ["bare MODULE",    `-module(mymod).\nf() -> MODULE:f().`],
  ["?FILE",          `-module(m).\nf() -> ?FILE.`],
  ["?LINE",          `-module(m).\nf() -> ?LINE.`],
]
const p = await getParser("erlang")
for (const [label, src] of cases) {
  const t = await p!.parse(src, "t.erl")
  const a: any = new RealErlangAnalyzer()
  const r = a.analyze(t!.rootNode, src, "t.erl")
  const rel = (r.relationships ?? []).map((e:any)=>`${e.type}:${e.target}`)
  console.log(`${label.padEnd(14)} ${JSON.stringify(rel)}`)
}
