import { run, dump } from "./probe"
const src = `class A { m() { return 1 } }
const a = new A()
a.m()
`
const { res } = await run(src)
const { syms, rels } = dump(res)
console.log(JSON.stringify({ syms, rels }, null, 1))
