// After TS-C5-001: broker shapes still emit (event-bus names + constructors).
import { ASTEngine } from "../../../../src/ast/engine"
import { extractBridgeBrokerFacts } from "../../../../src/ast/bridge-extract-broker"
const cases: Array<[string, string, string[]]> = [
  ["eventBus emit/on", `eventBus.emit('user.created')\neventBus.on('user.created', h)`, ["requests:user.created", "defines:user.created"]],
  ["bus emit/on", `bus.emit('order.created')\nbus.on('order.created', h)`, ["requests:order.created", "defines:order.created"]],
  ["kafka ctor var", `const events = kafka.producer()\nevents.emit('user.created')`, ["requests:user.created"]],
  ["EventBus ctor var", `const b = new EventBus()\nb.on('order.created', h)`, ["defines:order.created"]],
  ["KafkaJS producer.send({topic})", `producer.send({ topic: 'orders.created', messages: [] })`, ["requests:orders.created"]],
  ["KafkaJS consumer.subscribe({topic})", `consumer.subscribe({ topic: 'orders' })`, ["defines:orders"]],
  ["amqplib", `channel.sendToQueue('jobs', Buffer.from(x))\nchannel.consume('jobs', cb)`, ["requests:jobs", "defines:jobs"]],
  ["redis", `redis.publish('events', payload)\nredis.subscribe('events')`, ["requests:events", "defines:events"]],
  ["sqs/sns", `sqs.sendMessage({ QueueUrl: 'https://sqs/q', MessageBody: 'x' })\nsns.publish({ TopicArn: 'arn:aws:sns:us:1:topic-x', Message: 'y' })`, ["requests:https://sqs/q", "requests:arn:aws:sns:us:1:topic-x"]],
]
for (const [label, src, want] of cases) {
  const t: any = await ASTEngine.parseTree("broker.ts", src)
  const fs = extractBridgeBrokerFacts({ language: "typescript", filePath: "broker.ts", content: src, root: t.tree.rootNode })
  const got = fs.map((f: any) => `${f.role}:${f.contractKey}`)
  const ok = want.every((w) => got.includes(w))
  console.log(label.padEnd(36), ok ? "OK" : "FAIL", JSON.stringify(got))
  try { t.tree?.delete?.() } catch {}
}
process.exit(0)
