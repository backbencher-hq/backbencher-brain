// ─────────────────────────────────────────────────────────────────────────────
// BRIDGE FACTS — broker APIs (message-contract) and built-artifact exports
// (abi-link), for the languages the shared extractor only covers in Java/Kotlin.
//
// AST only. Every topic / queue / channel literal is read from a string node
// via `stringLiterals`; comments and strings in non-call positions produce no
// fact (the call shape itself is the guard). No regex over source text.
//
// `message-contract` convention (mirrors extractMessageContracts in
// bridge-extract.ts): CONSUMER/listener/handler side = role "defines",
// PRODUCER/sender side = role "requests", contractKey = the literal topic,
// from = enclosing function/module symbol, to = kind "external" name=topic.
//
// `abi-link` covers the verifiable built-artifact shapes:
//   - JNI RegisterNatives `JNINativeMethod` tables (C/C++): binds facts keyed
//     by the Java native method name in the table.
//   - C/C++ export attributes `__declspec(dllexport)` and
//     `__attribute__((visibility("default")))` on function definitions and
//     declarations: binds facts keyed by the exported symbol name.
//   - `.def` files: the engine has no grammar for `.def` (detectLanguage
//     throws "Unsupported file type"), so the extractor skips them and states
//     that honestly rather than guessing from raw text.
// ─────────────────────────────────────────────────────────────────────────────
import type { BridgeFact } from "./bridge-contract"
import { walk, childNodes, stringLiterals, unquote, enclosingFunctionName } from "./bridge-ast-util"

type TSNode = any

export interface BridgeBrokerInput {
  language: string
  filePath: string
  content: string
  root: any
}

function normLang(language: string): string {
  const l = String(language ?? "").trim().toLowerCase()
  if (l === "tsx" || l === "mts" || l === "cts" || l === "ts") return "typescript"
  if (l === "jsx" || l === "mjs" || l === "cjs" || l === "js") return "javascript"
  if (l === "c#" || l === "c_sharp") return "csharp"
  return l
}

function isStringNode(n: TSNode): boolean {
  const t = String(n?.type ?? "")
  return (
    t === "string" || t === "template_string" || t === "string_literal" ||
    t === "interpreted_string_literal" || t === "raw_string_literal" ||
    t === "line_string_literal" || t === "multi_line_string_literal" ||
    t === "verbatim_string_literal" || t === "char_literal"
  )
}

/** A string literal at the top of this expression (not one nested in a call).
 *  Unwraps a single wrapper node (C# `argument`, C#/JS `parenthesized_expression`). */
function directString(n: TSNode): string {
  if (!n) return ""
  if (isStringNode(n)) return unquote(String(n.text ?? ""))
  if (n.type === "argument" || n.type === "parenthesized_expression") {
    const kids = childNodes(n)
    if (kids.length === 1) return directString(kids[0])
  }
  return ""
}

function calleeNode(call: TSNode): TSNode {
  if (!call) return null
  return call.childForFieldName?.("function") ??
    call.childForFieldName?.("name") ??
    childNodes(call)[0] ??
    null
}

/** The called member's final name: `a.b.send` -> `send`, `(*env)->RegisterNatives` -> `RegisterNatives`. */
function calleeName(call: TSNode): string {
  const callee = calleeNode(call)
  if (!callee) return ""
  let text = String(callee.text ?? "").trim()
  if (!text) return ""
  // C# generic invocation `bus.Publish<OrderCreated>` — drop the type args first.
  const lt = text.indexOf("<")
  if (lt >= 0) text = text.slice(0, lt)
  // Take the segment after the RIGHTMOST member-access separator, so a nested
  // call like `FutureRecord::to("orders").payload("x")` yields `payload` (not `to`).
  let seg = text
  let best = -1
  let bestLen = 0
  for (const sep of ["->", "::", "."]) {
    const i = text.lastIndexOf(sep)
    if (i >= 0 && i + sep.length > best) { best = i; bestLen = sep.length }
  }
  if (best >= 0) seg = text.slice(best + bestLen)
  seg = seg.trim()
  // leading identifier characters only
  let end = 0
  while (end < seg.length) {
    const c = seg.charCodeAt(end)
    const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95 || c === 36
    if (!ok) break
    end++
  }
  return seg.slice(0, end)
}

function argsNode(call: TSNode): TSNode {
  if (!call) return null
  const field = call.childForFieldName?.("arguments")
  if (field) return field
  return childNodes(call).find((c) => c.type === "argument_list" || c.type === "arguments") ?? null
}

function argChildren(args: TSNode): TSNode[] {
  return args ? childNodes(args) : []
}

function firstDirectStringArg(args: TSNode): string {
  const a = argChildren(args)
  if (a.length === 0) return ""
  return directString(a[0])
}

/** Strings in the first positional argument (a literal, or an array/reference of literals). */
function firstArgStrings(args: TSNode): string[] {
  const a = argChildren(args)
  if (a.length === 0) return []
  return stringLiterals(a[0]).filter((s) => s !== "")
}

function pythonKwString(args: TSNode, name: string): string {
  if (!args) return ""
  for (const c of argChildren(args)) {
    if (c.type !== "keyword_argument") continue
    const kids = childNodes(c)
    const k = String(kids[0]?.text ?? "").trim()
    if (k === name) {
      const s = pythonTopicString(kids[1])
      if (s) return s
    }
  }
  return ""
}

/** A Python string literal that can name a message topic / queue / channel. The
 *  grammar spells bytes, raw, unicode and f-strings as a `string` node too, so the
 *  node TEXT is read for its prefix: a bytes literal (`b'HTTP/1.1 200 OK'`), an
 *  f-string (`f'orders-{n}'`) or a raw literal is not a static topic and is refused.
 *  `PY-R4-XL01`: `sock.send(b'HTTP/1.1 200 OK\r\n\r\n')` in requests' own test suite was
 *  stored as a Kafka topic because `directString` only checked the node type. */
function pythonTopicString(node: TSNode): string {
  const s = directString(node)
  if (!s) return ""
  const raw = String(node?.text ?? "")
  let i = 0
  while (i < raw.length && raw[i] !== "'" && raw[i] !== '"') i++
  const prefix = raw.slice(0, i).toLowerCase()
  if (prefix.includes("b") || prefix.includes("f") || prefix.includes("r")) return ""
  return s
}

/** The receiver chain of a Python member call: `producer.send(...)` -> "producer",
 *  `self.connection.send(...)` -> "self.connection", a bare call -> "". */
function pythonReceiver(call: TSNode): string {
  const callee = calleeNode(call)
  if (!callee) return ""
  if (callee.type !== "attribute") return ""
  const kids = childNodes(callee)
  if (kids.length < 2) return ""
  return String(kids[0]?.text ?? "")
}

/** Broker-ish receiver name segments. `send`/`consume`/`publish`/`subscribe` are
 *  ordinary method names on sockets, HTTP responses and event emitters; a
 *  message-contract fact needs the receiver (a full dotted chain, or one of its
 *  segments) to NAME a broker — or be assigned from a broker constructor in the
 *  same file. Segment-boundary matching, never a substring: `self.connection.send`
 *  is not a broker, `kafka_producer.send` is. `PY-R4-XL01`. */
const PY_BROKER_SEGMENT = /^(?:producer|kafka|kafkaproducer|kafkaconnect|queue|queues|bus|broker|redis|strictredis|pubsub|channel|channels|sender|senders|publisher|publishers|amqp|rabbit|rabbitmq|sqs|sns|topic|topics|stream|streams)$/i
const PY_BROKER_SEGMENT_HINT = /(producer|kafka|queue|broker|pubsub|redis|rabbit|amqp|sqs|sns)/i

/** Python broker-client constructors whose result is a broker handle, so the
 *  assigned variable (`p = KafkaProducer(...)`) is accepted as a receiver. */
const PY_BROKER_CTOR = /(?:^|\.)(KafkaProducer|KafkaConsumer|Producer|Consumer|Redis|StrictRedis|SQS|SNS|Channel|Connection|BlockingConnection|App|Celery)$/

function pythonBrokerVars(root: TSNode): Set<string> {
  const vars = new Set<string>()
  walk(root, (node) => {
    if (!node || node.type !== "assignment") return
    const kids = childNodes(node)
    const left = kids[0]
    const right = kids[1]
    if (!left || left.type !== "identifier" || !right || right.type !== "call") return
    const callee = String(calleeNode(right)?.text ?? "")
    if (PY_BROKER_CTOR.test(callee)) vars.add(String(left.text ?? ""))
  })
  return vars
}

/** TS/JS object property value: `{ topic: 'x' }` / `{ QueueUrl: 'q' }`. */
function objectPropString(args: TSNode, prop: string): string {
  let found = ""
  walk(args, (n) => {
    if (found || !n || n.type !== "pair") return
    const kids = childNodes(n)
    if (kids.length < 2) return
    const key = String(kids[0]?.text ?? "").trim()
    if (key !== prop) return
    const arr = stringLiterals(kids[1])
    if (arr.length > 0 && arr[0]) found = arr[0]!
  })
  return found
}

/** Go composite-literal keyed element: `Topic: "x"` / `QueueUrl: "q"`. */
function goKeyedString(node: TSNode, prop: string): string {
  let found = ""
  walk(node, (n) => {
    if (found || !n || n.type !== "keyed_element") return
    const kids = childNodes(n)
    if (kids.length < 2) return
    if (String(kids[0]?.text ?? "").trim() !== prop) return
    const arr = stringLiterals(kids[1])
    if (arr.length > 0 && arr[0]) found = arr[0]!
  })
  return found
}

function messageFact(
  role: "defines" | "requests",
  topic: string,
  node: TSNode,
  api: string,
  lang: string,
  filePath: string,
): BridgeFact | null {
  const t = String(topic ?? "").trim()
  if (!t || t.length > 200 || t.startsWith("/")) return null
  const line = (node?.startPosition?.row ?? 0) + 1
  return {
    mechanism: "message-contract",
    role,
    evidenceKind: "ast",
    certainty: "declared",
    from: { kind: "symbol", name: enclosingFunctionName(node) ?? "(module)", file: filePath, line },
    to: { kind: "external", name: t, file: filePath },
    contractKey: t,
    witness: `${lang} ${api} topic ${JSON.stringify(t)}`,
    line,
    sourceLanguage: lang,
  }
}

// ── TypeScript / JavaScript ─────────────────────────────────────────────────

/** Broker-ish receiver name segments for TS/JS (TS-C5-001). `send` / `publish` /
 *  `subscribe` / `consume` / `emit` / `on` are ordinary method names on HTTP
 *  responses, sockets, DOM nodes and Vue component instances; a message-contract
 *  fact needs the receiver (a full dotted chain, or one of its segments) to NAME a
 *  broker or shared event bus — or be assigned from a broker constructor in the same
 *  file. Segment-boundary matching, never a substring. Mirrors `PY_BROKER_SEGMENT`
 *  (`PY-R4-XL01`): the Python arm was guarded first, the TS `send()` arm in round 4
 *  (TS-C4-004), and the `emit`/`on` arm here after a Vue component's `emit('click')`
 *  was stored as a message topic that could pair with a backend topic named `click`. */
const TS_BROKER_SEGMENT = /^(?:producer|producers|kafka|kafkajs|broker|brokers|bus|eventbus|event_bus|event-bus|redis|queue|queues|nats|amqp|rabbit|rabbitmq|sqs|sns|topic|topics|channel|channels|pubsub|sender|senders|publisher|publishers|stream|streams|consumer|consumers)$/i

/** Broker client constructors whose result is a broker/event-bus handle, so the
 *  assigned variable (`const events = kafka.producer()`) is accepted as a receiver. */
const TS_BROKER_CTOR = /(?:^|\.)(?:kafka\w*|producer|consumer|redis|strictredis|sqs|sns|channel|connection|blockingconnection|eventbus|nats\w*|amqp\w*|pubsub)$/i

function tsBrokerVars(root: TSNode): Set<string> {
  const vars = new Set<string>()
  walk(root, (node) => {
    if (!node || node.type !== "variable_declarator") return
    const kids = childNodes(node)
    const nameNode = kids[0]
    const value = kids[kids.length - 1]
    if (!nameNode || nameNode.type !== "identifier" || !value) return
    const isCall = value.type === "call_expression" || value.type === "new_expression"
    if (!isCall) return
    const callee = value.type === "new_expression"
      ? value.childForFieldName?.("constructor") ?? childNodes(value)[0]
      : calleeNode(value)
    let name = String(callee?.text ?? "").trim()
    const dot = name.lastIndexOf(".")
    if (dot >= 0) name = name.slice(dot + 1)
    if (TS_BROKER_CTOR.test(name)) vars.add(String(nameNode.text ?? ""))
  })
  return vars
}

function extractTsJsMessages(root: TSNode, filePath: string, lang: string, emit: (f: BridgeFact) => void): void {
  const brokerVars = tsBrokerVars(root)
  /** The receiver text of a member call (`a.b().send` -> "a", `producer` -> "producer"). */
  const receiverText = (node: TSNode): string => {
    const callee = calleeNode(node)
    if (!callee || callee.type !== "member_expression") return ""
    return String(callee.childForFieldName?.("object")?.text ?? childNodes(callee)[0]?.text ?? "")
  }
  /** True when the receiver names a broker / shared event bus at a segment boundary,
   *  or is a variable bound to a broker constructor in this file. A chain whose
   *  receiver is itself a call (`kafka.producer().send`) is refused: its receiver
   *  text is not a broker name (the call shape carries no binding). */
  const isBrokerReceiver = (node: TSNode): boolean => {
    const recv = receiverText(node)
    if (recv === "" || recv.includes("(")) return false
    const segments = recv.split(".").filter((s) => s !== "")
    if (segments.length === 0) return false
    if (brokerVars.has(segments[0]!)) return true
    return segments.some((s) => TS_BROKER_SEGMENT.test(s))
  }
  // TS-C4-004: `res.send`, `socket.send`, `client.send` are not message topics.
  const isProducerReceiver = (node: TSNode): boolean => {
    const recv = receiverText(node)
    if (recv === "") return false
    return /producer|kafka|kafkajs/i.test(recv)
  }
  walk(root, (node) => {
    if (!node || node.type !== "call_expression") return
    const name = calleeName(node)
    const args = argsNode(node)
    if (!args) return

    const add = (role: "defines" | "requests", topic: string, api: string) => {
      const f = messageFact(role, topic, node, api, lang, filePath)
      if (f) emit(f)
    }

    if (name === "send") {
      // KafkaJS: producer.send({ topic: 'x', messages: [] })
      const topic = objectPropString(args, "topic")
      if (topic) { add("requests", topic, "producer.send({topic})"); return }
      // Some wrappers: producer.send('topic', ...) — only a producer/kafka receiver.
      if (isProducerReceiver(node)) {
        const s = firstDirectStringArg(args)
        if (s) add("requests", s, "send(literal)")
      }
      return
    }
    if (name === "sendToQueue") {
      if (!isBrokerReceiver(node)) return
      const q = firstDirectStringArg(args)
      if (q) add("requests", q, "channel.sendToQueue(queue)")
      return
    }
    if (name === "consume") {
      if (!isBrokerReceiver(node)) return
      const q = firstDirectStringArg(args)
      if (q) add("defines", q, "channel.consume(queue)")
      return
    }
    if (name === "publish") {
      // SNS: sns.publish({ TopicArn: 'arn:...' })
      const arn = objectPropString(args, "TopicArn")
      if (arn) { add("requests", arn, "sns.publish({TopicArn})"); return }
      // Redis / pubsub: redis.publish('channel', ...) — only a broker receiver.
      if (!isBrokerReceiver(node)) return
      const s = firstDirectStringArg(args)
      if (s) add("requests", s, "redis.publish(channel)")
      return
    }
    if (name === "subscribe" || name === "psubscribe") {
      // KafkaJS: consumer.subscribe({ topic: 'orders' }) / { topics: ['a','b'] }
      if (!isBrokerReceiver(node)) return
      const topicObj = objectPropString(args, "topic")
      if (topicObj) { add("defines", topicObj, `kafkajs consumer.subscribe({topic})`); return }
      let topicsArr: string[] = []
      walk(args, (n) => {
        if (topicsArr.length || !n || n.type !== "pair") return
        const kids = childNodes(n)
        if (kids.length < 2 || String(kids[0]?.text ?? "").trim() !== "topics") return
        topicsArr = stringLiterals(kids[1]).filter((x) => x !== "")
      })
      for (const t of topicsArr) add("defines", t, `kafkajs consumer.subscribe({topics})`)
      if (topicsArr.length > 0) return
      const s = firstDirectStringArg(args)
      if (s) add("defines", s, `redis.${name}(channel)`)
      return
    }
    if (name === "emit") {
      // TS-C5-001: a Vue component's `emit('click')` / `instance.emit('focus')` is an
      // in-process component event, not a message shared across services. Only a
      // broker/bus receiver emits a fact (same rule as PY-R4-XL01 / TS-C4-004).
      if (!isBrokerReceiver(node)) return
      const s = firstDirectStringArg(args)
      if (s) add("requests", s, `${receiverText(node)}.emit(event)`)
      return
    }
    if (name === "on" || name === "once" || name === "addListener") {
      if (!isBrokerReceiver(node)) return
      const s = firstDirectStringArg(args)
      if (s) add("defines", s, `${receiverText(node)}.${name}(event)`)
      return
    }
    if (name === "sendMessage") {
      // SQS: sqs.sendMessage({ QueueUrl: 'https://...' })
      const q = objectPropString(args, "QueueUrl") || objectPropString(args, "queueUrl")
      if (q) add("requests", q, "sqs.sendMessage({QueueUrl})")
      return
    }
  })
}

// ── Python ──────────────────────────────────────────────────────────────────

function extractPythonMessages(root: TSNode, filePath: string, lang: string, emit: (f: BridgeFact) => void): void {
  const brokerVars = pythonBrokerVars(root)
  walk(root, (node) => {
    if (!node || node.type !== "call") return
    const name = calleeName(node)
    const args = argsNode(node)
    const recv = pythonReceiver(node)
    // `send` / `consume` / `publish` / `subscribe` are ordinary method names on sockets,
    // HTTP responses and local emitters. Only a broker-named receiver (or one assigned from a
    // broker constructor in this file) makes them a message contract. `PY-R4-XL01`:
    // requests' `sock.send(b'HTTP/1.1 200 OK')`, cython's `self.produce('commentline')` and
    // `self.connection.send` were stored as Kafka topics.
    //
    // A CHAINED call (`self._buf.append('x')`) has a receiver that is itself an expression,
    // not a name: only its ROOT identifier can be broker-bound (`broker.publish('x')`), so a
    // method call in the receiver path disqualifies the chain rather than letting an
    // arbitrary inner literal through.
    const recvRoot = recv.split(".")[0] ?? ""
    const recvHasCall = recv.includes("(")
    const recvSegments = recv.split(".").filter((s) => s !== "")
    const brokerNamed = recvSegments.some((s) => PY_BROKER_SEGMENT.test(s)) || PY_BROKER_SEGMENT_HINT.test(recvRoot)
    const brokerRecv = recv !== "" && !recvHasCall && (brokerNamed || brokerVars.has(recvRoot))
    const add = (role: "defines" | "requests", topic: string, api: string) => {
      const f = messageFact(role, topic, node, api, lang, filePath)
      if (f) emit(f)
    }
    if (name === "send") {
      if (!brokerRecv) return
      const s = pythonTopicString(argChildren(args)[0])
      if (s) add("requests", s, "producer.send(topic)")
      return
    }
    if (name === "produce") {
      if (!brokerRecv) return
      const s = pythonTopicString(argChildren(args)[0])
      if (s) add("requests", s, "producer.produce(topic)")
      return
    }
    if (name === "KafkaConsumer") {
      const s = pythonTopicString(argChildren(args)[0])
      if (s) add("defines", s, "KafkaConsumer(topic)")
      return
    }
    if (name === "basic_publish") {
      if (!brokerRecv) return
      const rk = pythonKwString(args, "routing_key")
      if (rk) add("requests", rk, "basic_publish(routing_key=...)")
      return
    }
    if (name === "basic_consume") {
      if (!brokerRecv) return
      const q = pythonKwString(args, "queue")
      if (q) add("defines", q, "basic_consume(queue=...)")
      return
    }
    if (name === "publish") {
      if (!brokerRecv) return
      const s = pythonTopicString(argChildren(args)[0])
      if (s) add("requests", s, "redis.publish(channel)")
      return
    }
    if (name === "subscribe" || name === "psubscribe") {
      if (!brokerRecv) return
      const s = pythonTopicString(argChildren(args)[0])
      if (s) add("defines", s, `redis.${name}(channel)`)
      return
    }
    if (name === "send_message") {
      if (!brokerRecv) return
      const q = pythonKwString(args, "QueueUrl")
      if (q) add("requests", q, "sqs.send_message(QueueUrl=...)")
      return
    }
    if (name === "consume") {
      if (!brokerRecv) return
      const q = pythonKwString(args, "queue") || pythonTopicString(argChildren(args)[0])
      if (q) add("defines", q, "consume(queue)")
      return
    }
  })
}

// ── Go ──────────────────────────────────────────────────────────────────────

function extractGoMessages(root: TSNode, filePath: string, lang: string, emit: (f: BridgeFact) => void): void {
  walk(root, (node) => {
    if (!node) return
    const add = (role: "defines" | "requests", topic: string, api: string, at: TSNode) => {
      const f = messageFact(role, topic, at, api, lang, filePath)
      if (f) emit(f)
    }
    // consumer.Topics = []string{"orders"}
    if (node.type === "assignment_statement") {
      const lhs = childNodes(node)[0]
      const lhsText = String(lhs?.text ?? "")
      if (lhsText.endsWith(".Topics")) {
        for (const t of stringLiterals(node)) {
          if (t) add("defines", t, "consumer.Topics", node)
        }
      }
      return
    }
    if (node.type !== "call_expression") return
    const name = calleeName(node)
    const args = argsNode(node)
    if (name === "SendMessage") {
      const topic = goKeyedString(args, "Topic")
      if (topic) add("requests", topic, "SendMessage(&ProducerMessage{Topic})", node)
      return
    }
    if (name === "Publish") {
      const s = firstDirectStringArg(args)
      if (s) add("requests", s, "Publish(subject)", node)
      return
    }
    if (name === "Subscribe") {
      const s = firstDirectStringArg(args)
      if (s) add("defines", s, "Subscribe(subject)", node)
      return
    }
    if (name === "NewReader" || name === "NewConsumer") {
      const topic = goKeyedString(args, "Topic")
      if (topic) add("defines", topic, `${name}(ReaderConfig{Topic})`, node)
      return
    }
    if (name === "NewWriter" || name === "NewProducer") {
      const topic = goKeyedString(args, "Topic")
      if (topic) add("requests", topic, `${name}(WriterConfig{Topic})`, node)
      return
    }
  })
}

// ── Rust ────────────────────────────────────────────────────────────────────

function rustRecordTopic(args: TSNode): string {
  let found = ""
  walk(args, (n) => {
    if (found || !n || n.type !== "call_expression") return
    if (calleeName(n) !== "to") return
    const a = argsNode(n)
    const s = a ? firstDirectStringArg(a) : ""
    if (s) found = s
  })
  return found
}

function extractRustMessages(root: TSNode, filePath: string, lang: string, emit: (f: BridgeFact) => void): void {
  // Broker evidence for a Rust file: a broker crate import or a broker-shaped receiver. Generic
  // `tx.send("hello")` (std::mpsc), `bus.subscribe("x")` or `redissub.subscribe("news")` are NOT
  // message brokers (RUST-W4-X-06) — the call name alone is not evidence.
  // Broker evidence is the RECEIVER of the call (producer/consumer/nc/kafka/nats/…), or a broker
  // import in the file. A bare `tx.send("hello")` / `bus.subscribe("x")` on an unknown receiver
  // is not a broker (RUST-W4-X-06).
  // Broker evidence: a broker CRATE import in the file text (rdkafka/nats/lapin/kafka/amqprs) and/or
  // a broker-shaped RECEIVER. A bare `tx.send("hello")` (std::mpsc) or `bus.subscribe("x")` has
  // neither and is not a broker fact (RUST-W4-X-06). Note `use` text is not a comment/string scan —
  // it is the import the file really declares (root.text includes the use tree).
  // The broker evidence must come from an actual `use` declaration, never from a comment or
  // string that merely names a broker crate (wave-5 probe: `// uses rdkafka` + mpsc `tx.send`
  // re-enabled a message fact). Read the use_declaration nodes' own text.
  let hasBrokerImport = false
  walk(root, (n) => {
    if (n && n.type === "use_declaration" && /(?:rdkafka|nats|lapin|amqprs|kafka|kube)/i.test(String(n.text ?? ""))) hasBrokerImport = true
  })
  walk(root, (node) => {
    if (!node || node.type !== "call_expression") return
    const name = calleeName(node)
    const args = argsNode(node)
    const fnNode = childNodes(node)[0]
    const recvText = String(
      (fnNode && fnNode.type === "field_expression" ? fnNode.childForFieldName?.("value")?.text : "")
      ?? (fnNode ? fnNode.text : "") ?? "",
    )
    const recvShape = /(?:producer|consumer|future|producer_|consumer_|kafka|nats|nc\b|nc\.|rdkafka|stream|connection|channel)/i.test(recvText)
    const add = (role: "defines" | "requests", topic: string, api: string) => {
      if (!recvShape && !hasBrokerImport) return
      const f = messageFact(role, topic, node, api, lang, filePath)
      if (f) emit(f)
    }
    if (name === "send") {
      // rdkafka: producer.send(FutureRecord::to("orders").payload(...), 0)
      const topic = rustRecordTopic(args)
      if (topic) { add("requests", topic, "send(FutureRecord::to(topic))"); return }
      const s = firstDirectStringArg(args)
      if (s) add("requests", s, "send(topic)")
      return
    }
    if (name === "subscribe") {
      // rdkafka StreamConsumer: consumer.subscribe(&["orders", "billing"])
      const topics = firstArgStrings(args)
      if (topics.length > 0) {
        for (const t of topics) add("defines", t, "subscribe([topics])")
        return
      }
      const s = firstDirectStringArg(args)
      if (s) add("defines", s, "subscribe(subject)")
      return
    }
    if (name === "publish") {
      // nats: nc.publish("subject", payload)
      const s = firstDirectStringArg(args)
      if (s) add("requests", s, "publish(subject)")
      return
    }
    if (name === "produce") {
      const s = firstDirectStringArg(args)
      if (s) add("requests", s, "produce(topic)")
      return
    }
    // RUST-W6-X-04 (wave 6): lapin/amqprs (RabbitMQ) — `basic_publish(exchange, routing_key, ..)`
    // carries the routing key as the SECOND argument; `basic_consume(queue, ..)` the queue name
    // as the first. Evidence is still the broker import/receiver gate above.
    if (name === "basic_publish" || name === "basicPublish") {
      const a = argChildren(args)
      // amqprs: `basic_publish(BasicPublishArguments::new(exchange, routing_key), payload)` —
      // the routing key is the SECOND literal inside the arguments constructor.
      if (a[0]) {
        const innerLits = stringLiterals(a[0])
        if (innerLits.length >= 2) { add("requests", innerLits[1]!, "basic_publish(BasicPublishArguments::new(exchange, routing_key))"); return }
      }
      const rk = a[1] ? firstDirectStringArg(a[1]) || (a[1] ? stringLiterals(a[1])[0] : undefined) : undefined
      if (rk) add("requests", rk, "basic_publish(exchange, routing_key)")
      return
    }
    if (name === "basic_consume" || name === "basicConsume") {
      const s = firstDirectStringArg(args)
      if (s) add("defines", s, "basic_consume(queue)")
      return
    }
  })
}

// ── C# ──────────────────────────────────────────────────────────────────────

function extractCSharpMessages(root: TSNode, filePath: string, lang: string, emit: (f: BridgeFact) => void): void {
  walk(root, (node) => {
    if (!node || node.type !== "invocation_expression") return
    const name = calleeName(node)
    const args = argsNode(node)
    const add = (role: "defines" | "requests", topic: string, api: string) => {
      const f = messageFact(role, topic, node, api, lang, filePath)
      if (f) emit(f)
    }
    if (name === "BasicPublish") {
      // RabbitMQ: channel.BasicPublish(exchange, routingKey, props, body)
      const a = argChildren(args)
      const rk = directString(a[1])
      if (rk) add("requests", rk, "BasicPublish(exchange, routingKey)")
      return
    }
    if (name === "BasicConsume") {
      // RabbitMQ: channel.BasicConsume(queue, autoAck, consumer)
      const q = firstDirectStringArg(args)
      if (q) add("defines", q, "BasicConsume(queue)")
      return
    }
    if (name === "Publish") {
      // MassTransit Publish<T>(message) has no topic literal -> skip.
      // Only a Publish carrying a literal topic/routing name is emitted.
      const s = firstDirectStringArg(args)
      if (s) add("requests", s, "Publish(topic)")
      return
    }
    if (name === "Subscribe") {
      const s = firstDirectStringArg(args)
      if (s) add("defines", s, "Subscribe(topic)")
      return
    }
  })
}

// ── ABI: JNI RegisterNatives tables + C/C++ export attributes ────────────────

function firstIdentifierText(node: TSNode): string {
  let found = ""
  walk(node, (n) => {
    if (found || !n) return
    if (n.type === "identifier" || n.type === "field_identifier") found = String(n.text ?? "")
  })
  return found
}

function functionDeclaratorName(decl: TSNode): string {
  const isFn = (n: TSNode): boolean => n && (n.type === "function_declarator" || n.type === "declarator")
  let fd: TSNode = null
  for (const c of childNodes(decl)) {
    if (c.type === "function_declarator") { fd = c; break }
    if (isFn(c)) {
      const nested = childNodes(c).find((x) => x.type === "function_declarator")
      if (nested) { fd = nested; break }
    }
  }
  if (!fd) return ""
  // The function name is the first identifier before the parameter list.
  let name = ""
  walk(fd, (n) => {
    if (name || !n) return
    if (n.type === "parameter_list") return
    if (n.type === "identifier") name = String(n.text ?? "")
  })
  return name
}

/** Char-scan (no regex) of the same-line prefix for an export attribute. */
function exportAttributePrefix(decl: TSNode, content: string): string {
  const start = typeof decl.startIndex === "number" ? decl.startIndex : 0
  const lineStart = content.lastIndexOf("\n", start - 1) + 1
  let prefix = content.slice(lineStart, start)
  // strip block comments from the prefix
  let cleaned = ""
  for (let i = 0; i < prefix.length; i++) {
    if (prefix[i] === "/" && prefix[i + 1] === "*") {
      const end = prefix.indexOf("*/", i + 2)
      i = end < 0 ? prefix.length : end + 1
      continue
    }
    cleaned += prefix[i]!
  }
  // only the portion after the last statement terminator can belong to this decl
  const semi = cleaned.lastIndexOf(";")
  if (semi >= 0) cleaned = cleaned.slice(semi + 1)
  const brace = cleaned.lastIndexOf("}")
  if (brace >= 0) cleaned = cleaned.slice(brace + 1)
  if (cleaned.includes("dllexport")) return "__declspec(dllexport)"
  const vis = cleaned.indexOf("visibility")
  const def = cleaned.indexOf("default")
  if (vis >= 0 && def >= 0) return '__attribute__((visibility("default")))'
  return ""
}

function extractAbiC(root: TSNode, filePath: string, content: string, lang: string, emit: (f: BridgeFact) => void): void {
  let jniContext = false
  walk(root, (n) => {
    if (!n) return
    if (n.type === "call_expression" && calleeName(n) === "RegisterNatives") jniContext = true
    if (n.type === "function_definition") {
      const nm = functionDeclaratorName(n)
      if (nm.startsWith("Java_") || nm === "JNI_OnLoad") jniContext = true
    }
  })

  // 1. JNI RegisterNatives table: `static JNINativeMethod methods[] = {
  //      {"nativeFoo", "(I)V", (void*)&foo}, ... }`
  //
  // JAVA-W3-X-001 (wave 3): the table entry names the BARE Java method (`nativeFoo`),
  // while the Java side's `extractJavaFacts` keys a `native` declaration by its MANGLED
  // ABI name (`Java_com_example_Foo_nativeFoo`). Keying this row by the bare name made
  // the same JNI contract unable to pair (probe r3-jni-registernatives-probe.ts:
  // RegisterNatives entry paired with Java nativeFoo -> false). RegisterNatives is the
  // runtime-registration variant of the SAME ABI: the class it registers on is the
  // class named by a `Java_*` function in the same C file (the file that also defines
  // the bound function), so the canonical key is `Java_<mangled class>_<mangled
  // method>`. When the C file names no `Java_*` class symbol the class is unrecoverable
  // from the C side; the fact keeps the bare key and the witness says so — it is a
  // visible fact that cannot pretend to be a paired ABI name.
  if (jniContext) {
    // Every `Java_<class>_<method>` export in this file, with its mangled class part.
    const javaExports: string[] = []
    // A `FindClass("com/example/Foo")` literal names the class the table is registered on
    // — the usual RegisterNatives shape (`JNI_OnLoad` -> FindClass -> RegisterNatives).
    let findClassLiteral = ""
    walk(root, (n) => {
      if (findClassLiteral || !n) return
      if (n.type !== "call_expression" || calleeName(n) !== "FindClass") return
      const args = argsNode(n)
      const kids = args ? childNodes(args) : []
      for (const k of kids) {
        if (!isStringNode(k)) continue
        const lit = directString(k)
        if (lit) { findClassLiteral = lit; break }
      }
    })
    walk(root, (n) => {
      if (!n || n.type !== "function_definition") return
      const nm = functionDeclaratorName(n)
      if (nm.startsWith("Java_") && nm.length > "Java_".length && !javaExports.includes(nm)) javaExports.push(nm)
    })
    // JNI method-name mangling: `_` -> `_1`, `$` -> `_00024`, other non-alnum -> `_0xxxx`.
    const jniMethodMangle = (text: string): string => {
      let out = ""
      for (const ch of text) {
        if (ch === "_") out += "_1"
        else if (ch === "$") out += "_00024"
        else if (/[A-Za-z0-9]/.test(ch)) out += ch
        else out += "_0" + (ch.codePointAt(0) ?? 0).toString(16).padStart(4, "0")
      }
      return out
    }
    /** The mangled class part the table registers on, or "". Priority: an explicit
     *  `FindClass` literal; a unique `Java_*` class export in the file; the unique export
     *  whose suffix names this method. Any ambiguity yields "" (bare key, declared gap). */
    const classPartForMethod = (methodName: string): string => {
      if (findClassLiteral) return findClassLiteral.replace(/\./g, "/").replace(/\//g, "_")
      const suffixes = javaExports.map((nm) => nm.slice("Java_".length))
      const suffix = "_" + jniMethodMangle(methodName)
      const matches: string[] = []
      for (const rest of suffixes) if (rest.endsWith(suffix)) matches.push(rest.slice(0, rest.length - suffix.length))
      const uniq = new Set(matches)
      if (uniq.size === 1) return [...uniq][0]!
      // The class part of every export in the file, when they all agree on one class.
      const classParts = new Set<string>()
      for (const rest of suffixes) {
        const cut = rest.lastIndexOf("_")
        if (cut > 0) classParts.add(rest.slice(0, cut))
      }
      return classParts.size === 1 ? [...classParts][0]! : ""
    }
    walk(root, (node) => {
      if (!node || node.type !== "declaration") return
      // The table's type must be JNINativeMethod in the declaration text.
      if (!String(node.text ?? "").includes("JNINativeMethod")) return
      walk(node, (row) => {
        if (!row || row.type !== "initializer_list") return
        const kids = childNodes(row)
        if (kids.length < 2) return
        if (!isStringNode(kids[0]) || !isStringNode(kids[1])) return
        const methodName = directString(kids[0])
        if (!methodName) return
        const boundFn = kids[2] ? firstIdentifierText(kids[2]) : ""
        if (!boundFn) return
        const line = (row.startPosition?.row ?? 0) + 1
        // Canonical ABI key: `Java_<mangled class>_<mangled method>` when the class is
        // recoverable (FindClass literal, or the file's Java_* class exports), else the
        // bare name (declared gap, visible in the witness).
        const cls = classPartForMethod(methodName)
        const abiKey = cls ? `Java_${cls}_${jniMethodMangle(methodName)}` : methodName
        emit({
          mechanism: "abi-link",
          role: "binds",
          evidenceKind: "ast",
          certainty: "declared",
          from: { kind: "symbol", name: boundFn, file: filePath, line },
          to: { kind: "external", name: abiKey, file: filePath },
          contractKey: abiKey,
          witness: `${lang} JNI RegisterNatives entry ${JSON.stringify(methodName)} -> ${boundFn}${cls ? ` (JNI ABI ${abiKey})` : " (bare key: no Java_ class export in file)"}`,
          line,
          sourceLanguage: lang,
        })
      })
    })
  }

  // 2. `__declspec(dllexport)` / `__attribute__((visibility("default")))`
  //    on function definitions and declarations.
  walk(root, (node) => {
    if (!node) return
    const t = String(node.type ?? "")
    if (t !== "function_definition" && t !== "declaration") return
    const name = functionDeclaratorName(node)
    if (!name) return
    const marker = exportAttributePrefix(node, content)
    if (!marker) return
    const line = (node.startPosition?.row ?? 0) + 1
    emit({
      mechanism: "abi-link",
      role: "binds",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "symbol", name, file: filePath, line },
      to: { kind: "external", name, file: filePath },
      contractKey: name,
      witness: `${lang} ${marker} export ${name}`,
      line,
      sourceLanguage: lang,
    })
  })
}

// ── Entry point ─────────────────────────────────────────────────────────────

export function extractBridgeBrokerFacts(input: BridgeBrokerInput): BridgeFact[] {
  const filePath = input.filePath
  const lang = String(input.language ?? "").trim().toLowerCase()
  const family = normLang(lang)
  const content = String(input.content ?? "")
  const root = input.root

  const out: BridgeFact[] = []
  if (!root) return out

  // `.def` files have no grammar in this engine (detectLanguage throws
  // "Unsupported file type"), so there is no structured tree to read. A raw
  // `.def` parse would require a regex fallback (a `candidate` fact), which
  // this lane deliberately does not emit. Documented gap, not silent guessing.
  if (filePath.toLowerCase().endsWith(".def") || family === "def") return out

  const seen = new Set<string>()
  const emit = (f: BridgeFact): void => {
    const key = `${f.mechanism}|${f.role}|${f.contractKey ?? ""}|${f.from?.name ?? ""}|${f.line ?? ""}`
    if (seen.has(key)) return
    seen.add(key)
    out.push(f)
  }

  try {
    if (family === "typescript" || family === "javascript") extractTsJsMessages(root, filePath, lang, emit)
    else if (family === "python") extractPythonMessages(root, filePath, lang, emit)
    else if (family === "go") extractGoMessages(root, filePath, lang, emit)
    else if (family === "rust") extractRustMessages(root, filePath, lang, emit)
    else if (family === "csharp") extractCSharpMessages(root, filePath, lang, emit)
    else if (family === "c" || family === "cpp") extractAbiC(root, filePath, content, lang, emit)
  } catch {
    // Bounded: a malformed parse never throws out of this lane.
    return out
  }
  return out
}
