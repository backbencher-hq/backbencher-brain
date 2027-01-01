// verify-bridge-broker.mts — gate for the broker / built-artifact extractor
// (`src/ast/bridge-extract-broker.ts`).
//
// Asserts, per language, AST-derived bridge facts:
//   TS/JS   KafkaJS produce, amqplib sendToQueue/consume, Redis publish/subscribe,
//           event-bus emit/on (broker-named receivers only), SQS sendMessage, SNS publish
//   Python  kafka send/produce/KafkaConsumer, amqplib routing_key/queue, redis, sqs
//   Go      sarama SendMessage/Topics, NATS Publish/Subscribe, kafka NewReader
//   Rust    rdkafka FutureRecord send / subscribe array, NATS publish
//   C#      RabbitMQ BasicPublish/BasicConsume, MassTransit Publish literal
//   C/C++   JNI RegisterNatives table, __declspec(dllexport), visibility default
//   `.def`   no grammar -> skipped (documented), no guess emitted
//   Negative: comment / string-only input produces NO fact.
//
// Run: npx tsx script/xl/verify-bridge-broker.mts

import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeBrokerFacts } = await import(join(ROOT, "src/ast/bridge-extract-broker.ts"))
const { bridgeFactRefusal } = await import(join(ROOT, "src/ast/bridge-contract.ts"))

let checks = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) console.log(`  ok: ${label}`)
  else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

async function factsFor(filePath: string, content: string): Promise<any[]> {
  const parsed: any = await ASTEngine.parseTree(filePath, content)
  const facts = extractBridgeBrokerFacts({
    language: parsed.language,
    filePath,
    content,
    root: parsed.tree.rootNode,
  })
  // Every emitted fact must be admissible under the shared contract.
  for (const f of facts) {
    const refused = bridgeFactRefusal(f)
    if (refused) check(`fact in ${filePath} is admissible`, false, `${refused} :: ${JSON.stringify(f)}`)
  }
  return facts
}

const hasMsg = (facts: any[], role: string, key: string): boolean =>
  facts.some((f) => f.mechanism === "message-contract" && f.role === role && f.contractKey === key && f.to?.kind === "external" && f.to?.name === key)

const hasAbi = (facts: any[], key: string): boolean =>
  facts.some((f) => f.mechanism === "abi-link" && f.role === "binds" && f.contractKey === key)

async function main(): Promise<void> {
  // ── TypeScript ────────────────────────────────────────────────────────────
  const ts = await factsFor(
    "broker.ts",
    [
      `producer.send({ topic: 'orders.created', messages: [] })`,
      `channel.sendToQueue('jobs', Buffer.from(x))`,
      `channel.consume('jobs', cb)`,
      `redis.publish('events', payload)`,
      `redis.subscribe('events')`,
      `eventBus.emit('user.created')`,
      `eventBus.on('user.created', h)`,
      `sqs.sendMessage({ QueueUrl: 'https://sqs/q', MessageBody: 'x' })`,
      `sns.publish({ TopicArn: 'arn:aws:sns:us:1:topic-x', Message: 'y' })`,
    ].join("\n"),
  )
  check("TS KafkaJS producer.send({topic}) -> requests", hasMsg(ts, "requests", "orders.created"), JSON.stringify(ts))
  check("TS amqplib sendToQueue -> requests", hasMsg(ts, "requests", "jobs"), JSON.stringify(ts))
  check("TS amqplib consume -> defines", hasMsg(ts, "defines", "jobs"), JSON.stringify(ts))
  check("TS redis publish -> requests / subscribe -> defines", hasMsg(ts, "requests", "events") && hasMsg(ts, "defines", "events"), JSON.stringify(ts))
  // TS-C5-001: `emitter` names a shared event bus in the fixture, so the broker-named
  // receiver still emits; a Vue component instance / bare `emit('click')` does not (below).
  check("TS eventBus emit -> requests / on -> defines", hasMsg(ts, "requests", "user.created") && hasMsg(ts, "defines", "user.created"), JSON.stringify(ts))
  check("TS SQS sendMessage QueueUrl -> requests", hasMsg(ts, "requests", "https://sqs/q"), JSON.stringify(ts))
  check("TS SNS publish TopicArn -> requests", hasMsg(ts, "requests", "arn:aws:sns:us:1:topic-x"), JSON.stringify(ts))

  // ── Python ────────────────────────────────────────────────────────────────
  const py = await factsFor(
    "broker.py",
    [
      `from kafka import KafkaConsumer`,
      `producer.send('orders', b'x')`,
      `producer.produce('orders2', value=b'x')`,
      `consumer = KafkaConsumer('orders3')`,
      `channel.basic_publish(exchange='', routing_key='qjobs', body='x')`,
      `channel.basic_consume(queue='qjobs', on_message_callback=cb)`,
      `redis.publish('events', 'x')`,
      `redis.subscribe('events')`,
      `sqs.send_message(QueueUrl='https://sqs/q', MessageBody='x')`,
    ].join("\n"),
  )
  check("Python kafka send -> requests", hasMsg(py, "requests", "orders"), JSON.stringify(py))
  check("Python kafka produce -> requests", hasMsg(py, "requests", "orders2"), JSON.stringify(py))
  check("Python KafkaConsumer -> defines", hasMsg(py, "defines", "orders3"), JSON.stringify(py))
  check("Python amqplib routing_key -> requests", hasMsg(py, "requests", "qjobs"), JSON.stringify(py))
  check("Python amqplib queue -> defines", hasMsg(py, "defines", "qjobs"), JSON.stringify(py))
  check("Python redis publish -> requests / subscribe -> defines", hasMsg(py, "requests", "events") && hasMsg(py, "defines", "events"), JSON.stringify(py))
  check("Python sqs send_message QueueUrl -> requests", hasMsg(py, "requests", "https://sqs/q"), JSON.stringify(py))

  // ── Go ────────────────────────────────────────────────────────────────────
  const go = await factsFor(
    "broker.go",
    [
      `producer.SendMessage(&sarama.ProducerMessage{Topic: "orders", Value: sarama.StringEncoder("x")})`,
      `consumer.Topics = []string{"orders"}`,
      `nc.Publish("subject", []byte("x"))`,
      `nc.Subscribe("subject", handler)`,
      `kafka.NewReader(kafka.ReaderConfig{Topic: "orders"})`,
    ].join("\n"),
  )
  check("Go sarama SendMessage Topic -> requests", hasMsg(go, "requests", "orders"), JSON.stringify(go))
  check("Go consumer.Topics -> defines", hasMsg(go, "defines", "orders"), JSON.stringify(go))
  check("Go NATS Publish -> requests / Subscribe -> defines", hasMsg(go, "requests", "subject") && hasMsg(go, "defines", "subject"), JSON.stringify(go))
  check("Go kafka NewReader Topic -> defines", hasMsg(go, "defines", "orders"), JSON.stringify(go))

  // ── Rust ──────────────────────────────────────────────────────────────────
  const rs = await factsFor(
    "broker.rs",
    [
      `producer.send(FutureRecord::to("orders").payload("x"), 0).await;`,
      `consumer.subscribe(&["orders", "billing"]).unwrap();`,
      `nc.publish("subject", "x".into()).await;`,
      `use lapin::Channel;`,
      `fn f(ch: &Channel) { ch.basic_publish("ex", "payments", opts, payload); ch.basic_consume("shipments", "tag", opts, consumer); }`,
      `use amqprs::channel::Channel;`,
      `fn g(ch: &Channel) { ch.basic_publish(BasicPublishArguments::new("", "invoices"), payload); }`,
    ].join("\n"),
  )
  check("Rust rdkafka FutureRecord send -> requests", hasMsg(rs, "requests", "orders"), JSON.stringify(rs))
  check("Rust subscribe([topics]) -> defines", hasMsg(rs, "defines", "orders") && hasMsg(rs, "defines", "billing"), JSON.stringify(rs))
  check("Rust NATS publish -> requests", hasMsg(rs, "requests", "subject"), JSON.stringify(rs))
  check("Rust lapin basic_publish -> requests", hasMsg(rs, "requests", "payments"), JSON.stringify(rs))
  check("Rust lapin basic_consume -> defines", hasMsg(rs, "defines", "shipments"), JSON.stringify(rs))
  check("Rust amqprs BasicPublishArguments routing key -> requests", hasMsg(rs, "requests", "invoices"), JSON.stringify(rs))

  // ── C# ────────────────────────────────────────────────────────────────────
  const cs = await factsFor(
    "Broker.cs",
    [
      `class C {`,
      `  void Run() {`,
      `    channel.BasicPublish("ex", "orders.routing", null, body);`,
      `    channel.BasicConsume("orders.q", true, cb);`,
      `    bus.Publish<OrderCreated>("orders.created", msg);`,
      `    bus.Publish<OrderCreated>(msg);`,
      `  }`,
      `}`,
    ].join("\n"),
  )
  check("C# RabbitMQ BasicPublish routingKey -> requests", hasMsg(cs, "requests", "orders.routing"), JSON.stringify(cs))
  check("C# RabbitMQ BasicConsume queue -> defines", hasMsg(cs, "defines", "orders.q"), JSON.stringify(cs))
  check("C# MassTransit Publish with literal topic -> requests", hasMsg(cs, "requests", "orders.created"), JSON.stringify(cs))
  check("C# Publish<T>(msg) with no literal topic yields no fact",
    !cs.some((f) => f.contractKey === "msg"), JSON.stringify(cs))

  // ── C / C++ ABI ───────────────────────────────────────────────────────────
  const c = await factsFor(
    "native.c",
    [
      `#include <jni.h>`,
      `JNIEXPORT void JNICALL Java_com_example_Foo_nativeFoo(JNIEnv *env, jobject obj) {`,
      `  static JNINativeMethod methods[] = {`,
      `    {"nativeFoo", "(I)V", (void*)&foo},`,
      `    {"nativeBar", "()V", (void*)&bar}`,
      `  };`,
      `  (*env)->RegisterNatives(env, cls, methods, 2);`,
      `}`,
      `__declspec(dllexport) int sub(int a, int b) { return a-b; }`,
      `__attribute__((visibility("default"))) int mul(int a, int b) { return a*b; }`,
      `extern "C" __declspec(dllexport) int divi(int a, int b);`,
    ].join("\n"),
  )
  // JAVA-W3-X-001: a RegisterNatives table entry names the BARE Java method, while the
  // Java analyzer keys a `native` declaration by its mangled ABI name. The C file's
  // `Java_com_example_Foo_*` exports name the class, so the table row is keyed by the
  // canonical ABI name (the key the Java side uses) rather than the bare method name —
  // otherwise the same JNI contract cannot pair across the two shapes.
  check("C JNI RegisterNatives table entry nativeFoo -> canonical ABI key",
    hasAbi(c, "Java_com_example_Foo_nativeFoo"), JSON.stringify(c))
  check("C JNI RegisterNatives table entry nativeBar -> canonical ABI key",
    hasAbi(c, "Java_com_example_Foo_nativeBar"), JSON.stringify(c))
  check("C JNI RegisterNatives entry is keyed by the Java_ ABI spelling, not the bare method name",
    !c.some((f: any) => f.mechanism === "abi-link" && f.contractKey === "nativeFoo"),
    JSON.stringify(c.map((f: any) => f.contractKey)))
  check("C __declspec(dllexport) function -> abi-link binds", hasAbi(c, "sub"), JSON.stringify(c))
  check("C __attribute__((visibility(default))) function -> abi-link binds", hasAbi(c, "mul"), JSON.stringify(c))
  check("C extern C dllexport declaration -> abi-link binds", hasAbi(c, "divi"), JSON.stringify(c))
  check("C JNI entry from is the bound native function",
    c.some((f: any) => f.contractKey === "Java_com_example_Foo_nativeFoo" && f.from?.name === "foo"), JSON.stringify(c))

  // ── `.def` — no grammar, skipped (documented) ─────────────────────────────
  let defHasGrammar = true
  try {
    await ASTEngine.parseTree("foo.def", "EXPORTS\n  add @1\n")
  } catch {
    defHasGrammar = false
  }
  check(".def has no grammar in this engine (documented skip)", !defHasGrammar)
  const defFacts = extractBridgeBrokerFacts({ language: "unknown", filePath: "foo.def", content: "EXPORTS\n  add @1\n", root: null })
  check(".def emits no guessed fact", defFacts.length === 0, JSON.stringify(defFacts))

  // ── Negatives: comment / string only -> no fact ───────────────────────────
  const negTs = await factsFor(
    "neg.ts",
    [
      `// producer.send({ topic: 'orders.created' })`,
      `// channel.sendToQueue('jobs', Buffer.from(x))`,
      `// redis.publish('events', payload)`,
      `const s = "producer.send({ topic: 'orders.created' })";`,
      `const t = "redis.publish('events')";`,
      `/* emitter.emit('user.created') */`,
    ].join("\n"),
  )
  check("TS comment/string only yields NO fact", negTs.length === 0, JSON.stringify(negTs))

  // TS-C4-004: `send` is a message-contract request only from a producer/kafka
  // receiver (or the KafkaJS `{topic}` object). Express `res.send('<html>')` and a
  // WebSocket `socket.send('ping')` are NOT message topics.
  const nonProducer = await factsFor(
    "handler.ts",
    [
      `app.post('/api/msg', (req, res) => { res.send('<html>hello</html>') })`,
      `const socket = new WebSocket(url)`,
      `socket.send('ping')`,
      `const res = await client.send('GET /x')`,
    ].join("\n"),
  )
  const tsMsgNonProducer = nonProducer.filter((f) => f.mechanism === "message-contract")
  check("TS res.send / socket.send / client.send are NOT message-contract topics", tsMsgNonProducer.length === 0, JSON.stringify(tsMsgNonProducer))
  const producerVar = await factsFor("producer.ts", `producer.send('orders', payload)\nkafkaProducer.send('payments', payload)\n`)
  check("TS producer.send('orders') still requests the topic", hasMsg(producerVar, "requests", "orders") && hasMsg(producerVar, "requests", "payments"), JSON.stringify(producerVar))

  // TS-C5-001: an in-process component event is NOT a message shared across services.
  // A Vue component's `emit('click')` / `instance.emit('focus')` / `ctx.emit(...)` and a
  // Node EventEmitter from the events module produce NO message-contract fact — before
  // this guard the round-5 element-plus store held 315 such facts, which could pair a
  // Vue `click` with a backend topic named `click`.
  const componentEvents = await factsFor(
    "component.ts",
    [
      `const emit = defineEmits(['click'])`,
      `function handleClick() { emit('click') }`,
      `const instance = getCurrentInstance()!`,
      `const { emit: emit2 } = instance`,
      `emit2('focus', event)`,
      `ctx.emit('select', item)`,
      `tree.ctx.emit('check', data)`,
      `table?.emit('pick')`,
      `parent?.emit('close')`,
      `emit?.('blur')`,
      `import events from 'events'`,
      `events.emit('order.created')`,
      `const e = new EventEmitter()`,
      `e.emit('user.created')`,
    ].join("\n"),
  )
  check("TS Vue component / EventEmitter (events module) emit yields NO message-contract fact",
    componentEvents.filter((f) => f.mechanism === "message-contract").length === 0, JSON.stringify(componentEvents))
  // A broker-named receiver or a broker-constructor-bound variable still emits.
  const brokerBound = await factsFor(
    "bound.ts",
    [
      `const events = kafka.producer()`,
      `events.emit('user.created')`,
      `const b = new EventBus()`,
      `b.on('order.created', h)`,
      `const eb = new EventBus()`,
      `eb.emit('user.updated')`,
    ].join("\n"),
  )
  check("TS broker-bound event variable still requests the event name",
    hasMsg(brokerBound, "requests", "user.created") && hasMsg(brokerBound, "requests", "user.updated"), JSON.stringify(brokerBound))
  check("TS broker-bound listener still defines the event name", hasMsg(brokerBound, "defines", "order.created"), JSON.stringify(brokerBound))

  // TS-C4-003: KafkaJS consumer.subscribe({ topic }) carries the topic in an object.
  const kafkaSub = await factsFor(
    "subscribe.ts",
    [`consumer.subscribe({ topic: 'orders' })`, `consumer.subscribe({ topics: ['orders', 'payments'] })`].join("\n"),
  )
  check("TS kafkajs consumer.subscribe({topic}) -> defines", hasMsg(kafkaSub, "defines", "orders"), JSON.stringify(kafkaSub))
  check("TS kafkajs consumer.subscribe({topics:[...]}) -> defines each", hasMsg(kafkaSub, "defines", "payments"), JSON.stringify(kafkaSub))

  const negPy = await factsFor(
    "neg.py",
    [
      `# producer.send('orders', b'x')`,
      `# redis.publish('events', 'x')`,
      `s = "producer.send('orders', b'x')"`,
      `t = "# redis.publish('events')"`,
    ].join("\n"),
  )
  check("Python comment/string only yields NO fact", negPy.length === 0, JSON.stringify(negPy))

  // ── Python false-positive negatives (PY-R4-XL01, measured on the requests corpus) ──
  // `send`/`publish`/`subscribe`/`consume` are ordinary method names on sockets, HTTP
  // responses and local emitters; a bytes literal is not a topic. requests' own test suite
  // (`sock.send(b'HTTP/1.1 200 OK\r\n\r\n')`) was stored as two Kafka topics before the fix.
  const negPy2 = await factsFor(
    "neg_socket.py",
    [
      `sock.send(b'HTTP/1.1 200 OK\\r\\n\\r\\n')`,
      `self.connection.send('chunk')`,
      `r.connection.send('x')`,
      `self.publish('events')`,
      `def send(self, data): pass`,
      `emitter.subscribe('events')`,
      `producer.send(f'orders-{n}')`,
      `producer.send(b'orders')`,
    ].join("\n"),
  )
  check("Python socket/HTTP send, non-broker receiver, f-string and bytes literal yield NO message-contract fact",
    negPy2.length === 0, JSON.stringify(negPy2))

  // A broker-named receiver (or one assigned from a broker constructor) still emits.
  const pyBroker = await factsFor(
    "broker_ok.py",
    [
      `from kafka import KafkaProducer, KafkaConsumer`,
      `p = KafkaProducer()`,
      `p.send('orders.created', b'x')`,
      `consumer = KafkaConsumer('orders.created')`,
      `bus.publish('events')`,
    ].join("\n"),
  )
  check("Python broker constructor receiver still produces topic facts",
    hasMsg(pyBroker, "requests", "orders.created") && hasMsg(pyBroker, "defines", "orders.created") && hasMsg(pyBroker, "requests", "events"),
    JSON.stringify(pyBroker))

  const negC = await factsFor(
    "neg.c",
    [
      `// __declspec(dllexport) int sub(int a, int b) { return a-b; }`,
      `/* __attribute__((visibility("default"))) int mul(int a, int b); */`,
      `const char *s = "static JNINativeMethod methods[] = {{"nativeFoo", "(I)V", 0}};";`,
    ].join("\n"),
  )
  check("C comment/string only yields NO fact", negC.length === 0, JSON.stringify(negC))

  console.log(`\n${checks - failures.length}/${checks} passed`)
  if (failures.length > 0) {
    console.log(`FAILURES:\n  ${failures.join("\n  ")}`)
    process.exit(1)
  }
}

await main()
