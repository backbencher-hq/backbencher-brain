import { ASTEngine } from "../../../../src/ast/engine"
import { extractBridgeBrokerFacts } from "../../../../src/ast/bridge-extract-broker"
const cases: Array<[string, string]> = [
  ["vue_defineemits", `import { defineEmits } from 'vue'\nconst emit = defineEmits(['click'])\nfunction h(){ emit('click') }\n`,],
  ["vue_component_instance", `export default { setup(props, { emit }) { emit('close') } }\n`,],
  ["vue_instance_emit", `const instance = getCurrentInstance()!\nconst { emit } = instance\nemit('focus', event)\n`,],
  ["vue_ctx_emit", `ctx.emit('select', item)\n`,],
  ["vue_tree_ctx_emit", `tree.ctx.emit('check', data)\n`,],
  ["vue_optional_emit", `table?.emit('pick')\nparent?.emit('close')\nemit?.('blur')\n`,],
  ["emitter_generic", `emitter.emit('user.created')\nemitter.on('user.created', h)\n`,],
  ["event_bus", `eventBus.emit('order.created', payload)\neventBus.on('order.created', handler)\n`,],
  ["bus_var", `bus.emit('order.created')\nbus.on('order.created', handler)\n`,],
  ["kafka_producer_emit", `kafkaProducer.emit('orders')\n`,],
  ["redis_publish", `redis.publish('events', payload)\nredis.subscribe('events')\n`,],
  ["node_events_module", `import events from 'events'\nevents.emit('order.created')\n`,],
]
for (const [name, src] of cases) {
  const t: any = await ASTEngine.parseTree("probe.ts", src)
  const fs = extractBridgeBrokerFacts({ language: "typescript", filePath: "probe.ts", content: src, root: t.tree.rootNode })
  console.log(name.padEnd(24), JSON.stringify(fs.map((f: any) => [f.role, f.contractKey, f.witness])))
  try { t.tree?.delete?.() } catch {}
}
