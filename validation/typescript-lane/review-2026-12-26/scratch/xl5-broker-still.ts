import { ASTEngine } from "../../../../src/ast/engine"
import { extractBridgeBrokerFacts } from "../../../../src/ast/bridge-extract-broker"
const shapes: Array<[string, string]> = [
  ["kafka producer.send({topic})", `producer.send({ topic: 'orders.created', messages: [] })`],
  ["kafka producer.send('topic')", `producer.send('orders', payload)\nkafkaProducer.send('payments', payload)`],
  ["amqplib sendToQueue/consume", `channel.sendToQueue('jobs', Buffer.from(x))\nchannel.consume('jobs', cb)`],
  ["redis publish/subscribe", `redis.publish('events', payload)\nredis.subscribe('events')`],
  ["emitter emit/on", `emitter.emit('user.created')\nemitter.on('user.created', h)`],
  ["eventBus emit/on", `eventBus.emit('order.created', payload)\neventBus.on('order.created', handler)`],
  ["bus emit/on", `bus.emit('order.created')\nbus.on('order.created', handler)`],
  ["kafka ctor var", `const events = kafka.producer()\nevents.emit('user.created')`],
  ["EventEmitter ctor var", `const e = new EventEmitter()\ne.emit('user.created')`],
  ["EventBus ctor var", `const b = new EventBus()\nb.on('order.created', h)`],
  ["sqs/sns", `sqs.sendMessage({ QueueUrl: 'https://sqs/q', MessageBody: 'x' })\nsns.publish({ TopicArn: 'arn:aws:sns:us:1:topic-x', Message: 'y' })`],
]
for (const [label, src] of shapes) {
  const t: any = await ASTEngine.parseTree("broker.ts", src)
  const fs = extractBridgeBrokerFacts({ language: "typescript", filePath: "broker.ts", content: src, root: t.tree.rootNode })
  console.log(label.padEnd(32), JSON.stringify(fs.map((f: any) => `${f.role}:${f.contractKey}`)))
  try { t.tree?.delete?.() } catch {}
}
const vueNeg = [
  ["vue emit defineEmits", `const emit = defineEmits(['click'])\nfunction h(){ emit('click') }\n`],
  ["vue instance.emit", `const instance = getCurrentInstance()!\nconst { emit } = instance\nemit('focus', event)\n`],
  ["vue ctx.emit", `ctx.emit('select', item)\n`],
  ["vue tree.ctx.emit", `tree.ctx.emit('check', data)\n`],
  ["vue optional table?.emit", `table?.emit('pick')\nparent?.emit('close')\n`],
  ["node events module", `import events from 'events'\nevents.emit('order.created')\n`],
  ["vue component emit (props,{emit})", `export default { setup(props, { emit }) { emit('close') } }\n`],
]
for (const [label, src] of vueNeg) {
  const t: any = await ASTEngine.parseTree("comp.ts", src)
  const fs = extractBridgeBrokerFacts({ language: "typescript", filePath: "comp.ts", content: src, root: t.tree.rootNode })
  console.log(label.padEnd(32), JSON.stringify(fs.map((f: any) => `${f.role}:${f.contractKey}`)))
  try { t.tree?.delete?.() } catch {}
}
