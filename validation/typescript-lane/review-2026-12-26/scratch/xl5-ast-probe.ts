import { ASTEngine } from "../../../../src/ast/engine"
const src = `const table = x
table?.emit('pick')
tree.ctx.emit('check')
const events = kafka.producer()
events.emit('user.created')
const e2 = new EventEmitter()
e2.emit('click')
emit?.('blur')
`
const t: any = await ASTEngine.parseTree("probe.ts", src)
function dump(n: any, d = 0) {
  if (d > 5) return
  console.log(" ".repeat(d) + n.type + " [" + String(n.text ?? "").replace(/\n/g,"\\n").slice(0, 50) + "]")
  for (let i = 0; i < n.childCount; i++) dump(n.child(i), d + 2)
}
dump(t.tree.rootNode)
