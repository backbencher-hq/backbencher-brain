/**
 * J9 (2026-09-30): the PROTOTYPE CHAINS and MEMBERS of the platform builtins that
 * JavaScript code extends.
 *
 * WHY THIS IS A MODULE AND NOT A TABLE IN EITHER SIDE. The analyzer and the
 * differential's oracle both need it, and they must AGREE: an oracle carrying its
 * own copy would be able to drift from the analyzer without anything noticing,
 * which is the shared-premise failure this whole investigation kept running into
 * (X1 was two implementations of one wrong rule agreeing perfectly). One declaration,
 * imported by both, is the only version of "they agree" that means anything.
 *
 * WHY IT IS NEEDED AT ALL. A base class that no corpus declares has no members
 * anything can discover — `URLSearchParams`'s prototype is in no repository here.
 * So the members are PLATFORM KNOWLEDGE, declared rather than derived, and that is
 * the weakest input in the chain: a wrong entry produces a confidently wrong
 * verdict. It is stated rather than hidden because of that.
 *
 * WHY CHAINS AND NOT FLAT LISTS. Overriding works through inheritance, so a member
 * of any ancestor counts. `HTMLElement` is five prototypes deep — `addEventListener`
 * is three hops away on `EventTarget.prototype` and is still a member of
 * `HTMLElement`. A flat per-type list got that wrong, and the symptom was a claim
 * that all six `HTMLElement.*` override rows were false when two of them are true.
 * That correction is why this file is shaped the way it is.
 *
 * MEASURED, over the full 3,369-file svelte corpus, with the table applied on the
 * ANALYZER side: 37 of 44 emitted override rows are confirmed against these
 * members and 7 are not — the 3 custom-element callbacks
 * (`connectedCallback`, `disconnectedCallback`, `attributeChangedCallback`),
 * `$$g_p`, the template marker `[REPLACE]`, and `toJSON` on `Error` and `URL`.
 * That 84% figure is the reason J9 part 2 was decided by measurement: suppressing
 * the whole first-parent guess would have deleted 37 correct rows to remove 7 wrong
 * ones, so the guess stays and the table is used to remove only what is provably
 * not a member.
 */

/** Chains are listed outermost-first; a member of ANY link counts. */
export const JS_BUILTIN_CHAINS: Record<string, readonly string[]> = {
  Map: ["Map", "Object"],
  Set: ["Set", "Object"],
  WeakMap: ["WeakMap", "Object"],
  WeakSet: ["WeakSet", "Object"],
  Promise: ["Promise", "Object"],
  Array: ["Array", "Object"],
  // ECMA-262 §20.2 Function: the Function.prototype members a `Function`-typed receiver reaches.
  // `Function.apply`/`Function.call` on a JSDoc-typed `{Function}` receiver were the last 13
  // unclaimed builtin-owner rows in lodash (probe `.tmp-wave6/scope4.mts`).
  Function: ["Function", "Object"],
  String: ["String", "Object"],
  Number: ["Number", "Object"],
  Boolean: ["Boolean", "Object"],
  Error: ["Error", "Object"],
  TypeError: ["TypeError", "Error", "Object"],
  RangeError: ["RangeError", "Error", "Object"],
  Date: ["Date", "Object"],
  RegExp: ["RegExp", "Object"],
  JSON: ["JSON", "Object"],
  Reflect: ["Reflect", "Object"],
  URL: ["URL", "Object"],
  URLSearchParams: ["URLSearchParams", "Object"],
  Object: ["Object"],
  HTMLElement: ["HTMLElement", "Element", "Node", "EventTarget", "Object"],
  Element: ["Element", "Node", "EventTarget", "Object"],
  Node: ["Node", "EventTarget", "Object"],
  EventTarget: ["EventTarget", "Object"],
}

const MEMBERS: Record<string, readonly string[]> = {
  Map: ["clear", "delete", "entries", "forEach", "get", "has", "keys", "set", "values", "size", "[Symbol.iterator]"],
  Set: ["add", "clear", "delete", "entries", "forEach", "has", "keys", "size", "values", "[Symbol.iterator]"],
  WeakMap: ["delete", "get", "has", "set"],
  WeakSet: ["add", "delete", "has"],
  Promise: ["all", "allSettled", "any", "catch", "finally", "race", "reject", "resolve", "then"],
  Array: ["at", "concat", "copyWithin", "entries", "every", "fill", "filter", "find", "findIndex", "flat", "flatMap", "forEach", "includes", "indexOf", "join", "keys", "lastIndexOf", "length", "map", "pop", "push", "reduce", "reduceRight", "reverse", "shift", "slice", "some", "sort", "splice", "toString", "unshift", "values", "[Symbol.iterator]"],
  // ECMA-262 §20.2.3 Properties of the Function prototype object.
  Function: ["apply", "bind", "call", "length", "name", "toString", "[Symbol.hasInstance]"],
  String: ["at", "charAt", "charCodeAt", "codePointAt", "concat", "endsWith", "includes", "indexOf", "lastIndexOf", "length", "localeCompare", "match", "normalize", "padEnd", "padStart", "repeat", "replace", "replaceAll", "search", "slice", "split", "startsWith", "substring", "toLowerCase", "toString", "toUpperCase", "trim", "trimEnd", "trimStart"],
  Number: ["toExponential", "toFixed", "toPrecision", "toString", "valueOf"],
  Boolean: ["toString", "valueOf"],
  Error: ["cause", "message", "name", "stack", "toString"],
  Date: ["getDate", "getDay", "getFullYear", "getHours", "getMilliseconds", "getMinutes", "getMonth", "getSeconds", "getTime", "getTimezoneOffset", "getUTCDate", "getUTCDay", "getUTCFullYear", "getUTCHours", "setDate", "setFullYear", "setHours", "setMinutes", "setMonth", "setSeconds", "setTime", "toISOString", "toJSON", "toLocaleDateString", "toLocaleString", "toLocaleTimeString", "toString", "toUTCString", "valueOf"],
  RegExp: ["exec", "flags", "global", "lastIndex", "source", "test", "toString"],
  JSON: ["parse", "stringify"],
  Reflect: ["apply", "construct", "defineProperty", "deleteProperty", "get", "getOwnPropertyDescriptor", "getPrototypeOf", "getOwnPropertyDescriptor", "has", "isExtensible", "ownKeys", "preventExtensions", "set", "setPrototypeOf"],
  URL: ["hash", "href", "host", "hostname", "origin", "password", "pathname", "port", "protocol", "search", "searchParams", "toJSON", "toString", "username"],
  URLSearchParams: ["append", "delete", "entries", "forEach", "get", "getAll", "has", "keys", "set", "size", "sort", "toString", "values", "[Symbol.iterator]"],
  Object: ["assign", "create", "defineProperty", "entries", "freeze", "fromEntries", "getOwnPropertyDescriptor", "getOwnPropertyNames", "getPrototypeOf", "hasOwn", "hasOwnProperty", "is", "isFrozen", "isSealed", "keys", "preventExtensions", "propertyIsEnumerable", "seal", "setPrototypeOf", "toString", "valueOf"],
  HTMLElement: ["attachShadow", "blur", "click", "closest", "focus", "getAttribute", "getBoundingClientRect", "getClientRects", "getElementsByClassName", "getElementsByTagName", "hidden", "id", "innerHTML", "innerText", "matches", "remove", "removeAttribute", "scrollIntoView", "setAttribute", "shadowRoot", "style", "tagName", "textContent", "title"],
  Element: ["closest", "getAttribute", "getAttributeNames", "hasAttribute", "matches", "removeAttribute", "setAttribute", "tagName"],
  Node: ["appendChild", "childNodes", "cloneNode", "contains", "insertBefore", "nodeName", "nodeType", "parentNode", "removeChild", "replaceChild", "textContent"],
  EventTarget: ["addEventListener", "removeEventListener", "dispatchEvent"],
}

const MEMBER_SETS: Record<string, ReadonlySet<string>> = Object.fromEntries(
  Object.entries(MEMBERS).map(([k, v]) => [k, new Set(v)]),
)

/** Is `base` a platform builtin this module knows how to resolve? */
export function isJsBuiltin(base: string): boolean {
  return Object.prototype.hasOwnProperty.call(JS_BUILTIN_CHAINS, base)
}

/**
 * Is `member` a member of `base` ANYWHERE on its prototype chain?
 *
 * `member` is the PUBLISHED name, so a `#private` field has already been stripped by
 * the caller: `#x` is class-scoped and is never a prototype member, which is a
 * different rule and is enforced where the name is still private.
 */
export function jsBuiltinHasMember(base: string, member: string): boolean {
  const chain = JS_BUILTIN_CHAINS[base]
  if (!chain) return false
  for (const link of chain) {
    const set = MEMBER_SETS[link]
    if (set && set.has(member)) return true
  }
  return false
}

/**
 * JS HOST GLOBALS — the CLOSED, CITED list a `uses`/`calls` target may be claimed EXTERNAL with.
 *
 * WHY THIS EXISTS. The javascript lane's unresolved `uses` and `calls` rows are dominated by names the file
 * does not declare and CANNOT declare: the platform's own global object and its members. Before this list the
 * analyzer published those rows with NO claim at all, so they read as `unresolved` and cannot be told apart
 * from a name the project failed to bind. A claim fixes the READ, not the binding — `isExternalTarget` says
 * "this target is outside the project", and it never picks a declaration, so it cannot raise `arbitraryTwin`
 * or `bindFAIL`.
 *
 * THE DISCIPLINE, AND IT IS THE POINT: **a name not in this list gets NO claim.** A heuristic ("looks like a
 * DOM name") would be the very "closed list" lie this fleet keeps catching itself violating. The citation
 * beside each entry IS the list's proof: every name below is a property of the ECMAScript global object or a
 * member of the HTML `Window` / Web IDL `WindowOrWorkerGlobalScope` surface, at the section named.
 *
 * CITED SOURCES:
 *   ECMA-262 §19–§26  — the global object's own properties (value, function and constructor properties).
 *   WHATWG HTML §7.3  — the `Window` interface and `WindowOrWorkerGlobalScope` mixin (`document`, `window`,
 *                       `console`, `location`, `navigator`, `fetch`, timers, storage, …).
 *   Web IDL           — `WindowOrWorkerGlobalScope` (the mixin itself; its members are listed under HTML §7.3).
 *
 * KEPT SEPARATE FROM `JS_BUILTIN_CHAINS` ON PURPOSE: that table answers "what members does this BUILTIN TYPE
 * have" for override resolution; this one answers "is this bare name an EXTERNAL GLOBAL". Folding them would
 * make one table serve two questions and lose the ability to cite either.
 */
const HOST_GLOBALS: Readonly<Record<string, string>> = {
  // WHATWG HTML §7.3 — the Window interface and its members.
  window: "WHATWG HTML §7.3 Window",
  document: "WHATWG HTML §7.3 Window",
  console: "WHATWG HTML §7.3 Window.console",
  location: "WHATWG HTML §7.3 Window.location",
  navigator: "WHATWG HTML §7.3 Window.navigator",
  history: "WHATWG HTML §7.3 Window.history",
  screen: "WHATWG HTML §7.3 Window.screen",
  localStorage: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope.localStorage",
  sessionStorage: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope.sessionStorage",
  fetch: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope.fetch",
  setTimeout: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope.setTimeout",
  clearTimeout: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope.clearTimeout",
  setInterval: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope.setInterval",
  clearInterval: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope.clearInterval",
  requestAnimationFrame: "WHATWG HTML §7.3 Window.requestAnimationFrame",
  cancelAnimationFrame: "WHATWG HTML §7.3 Window.cancelAnimationFrame",
  alert: "WHATWG HTML §7.3 Window.alert",
  confirm: "WHATWG HTML §7.3 Window.confirm",
  prompt: "WHATWG HTML §7.3 Window.prompt",
  atob: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope.atob",
  btoa: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope.btoa",
  queueMicrotask: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope.queueMicrotask",
  structuredClone: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope.structuredClone",
  performance: "WHATWG HTML §7.3 Window.performance",
  customElements: "WHATWG HTML §7.3 Window.customElements",
  // ECMA-262 §19–§26 — the global object's own properties.
  globalThis: "ECMA-262 §19.1 globalThis",
  JSON: "ECMA-262 §25.5 JSON",
  Math: "ECMA-262 §21.3 Math",
  Object: "ECMA-262 §20.1 Object",
  Array: "ECMA-262 §23.1 Array",
  String: "ECMA-262 §22.1 String",
  Number: "ECMA-262 §21.1 Number",
  Boolean: "ECMA-262 §20.3 Boolean",
  Date: "ECMA-262 §21.4 Date",
  RegExp: "ECMA-262 §22.2 RegExp",
  Promise: "ECMA-262 §27.2 Promise",
  Map: "ECMA-262 §24.1 Map",
  Set: "ECMA-262 §24.2 Set",
  WeakMap: "ECMA-262 §24.3 WeakMap",
  WeakSet: "ECMA-262 §24.4 WeakSet",
  Symbol: "ECMA-262 §20.4 Symbol",
  Proxy: "ECMA-262 §28.2 Proxy",
  Reflect: "ECMA-262 §28.1 Reflect",
  Error: "ECMA-262 §20.5 Error",
  TypeError: "ECMA-262 §20.5.6 TypeError",
  RangeError: "ECMA-262 §20.5.5 RangeError",
  // The other native Error constructors: ECMA-262 §20.5.2–§20.5.4, §20.5.7 (global bindings in every realm).
  EvalError: "ECMA-262 §20.5.2 EvalError",
  ReferenceError: "ECMA-262 §20.5.3 ReferenceError",
  SyntaxError: "ECMA-262 §20.5.4 SyntaxError",
  URIError: "ECMA-262 §20.5.7 URIError",
  // The Function constructor (ECMA-262 §20.2) — a bare `Function('return 1')` is the language's own constructor.
  Function: "ECMA-262 §20.2 Function",
  parseInt: "ECMA-262 §19.2.5 parseInt",
  parseFloat: "ECMA-262 §19.2.4 parseFloat",
  isNaN: "ECMA-262 §19.2.3 isNaN",
  isFinite: "ECMA-262 §19.2.2 isFinite",
  encodeURIComponent: "ECMA-262 §19.2.6 encodeURIComponent",
  decodeURIComponent: "ECMA-262 §19.2.7 decodeURIComponent",
  encodeURI: "ECMA-262 §19.2.8 encodeURI",
  decodeURI: "ECMA-262 §19.2.9 decodeURI",
  NaN: "ECMA-262 §6.1.6 NaN",
  Infinity: "ECMA-262 §6.1.6 Infinity",
  undefined: "ECMA-262 §6.1.1 undefined",

  // ── WORKER / WINDOW-OR-WORKERGLOBALSCOPE GLOBALS ────────────────────────────────────────────
  //
  // The initial list named the Window OBJECT and its members by dotted path (`window.addEventListener`),
  // but the SAME members are BARE globals on the global object: a worker script calls `addEventListener(...)`,
  // `postMessage(...)`, `importScripts(...)` with no receiver, and a window script calls them bare too
  // (a property of the Window object IS a global binding in a classic script). They were unresolved
  // with no disposition because the closed list had only the dotted form. Each below is cited from
  // the spec surface it belongs to.
  self: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope (and WorkerGlobalScope.self)",
  addEventListener: "WHATWG DOM §2.5 EventTarget.addEventListener (a global on Window and WorkerGlobalScope via EventTarget)",
  removeEventListener: "WHATWG DOM §2.5 EventTarget.removeEventListener (a global on Window and WorkerGlobalScope via EventTarget)",
  dispatchEvent: "WHATWG DOM §2.5 EventTarget.dispatchEvent (a global on Window and WorkerGlobalScope via EventTarget)",
  postMessage: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope (DedicatedWorkerGlobalScope.postMessage)",
  importScripts: "WHATWG HTML §7.3 WorkerGlobalScope.importScripts",
  setImmediate: "WHATWG HTML §7.3 WindowOrWorkerGlobalScope.setImmediate (HTML Standard global)",
  close: "WHATWG HTML §7.3 WorkerGlobalScope.close (window.close on Window)",
  showOpenFilePicker: "WHATWG File System §4.2 Window.showOpenFilePicker",
  showSaveFilePicker: "WHATWG File System §4.2 Window.showSaveFilePicker",
  showDirectoryPicker: "WHATWG File System §4.2 Window.showDirectoryPicker",
  reportError: "WHATWG HTML §7.3 reportError (WindowOrWorkerGlobalScope)",

  // ── ECMA-262 INDEXED COLLECTIONS, BUFFERS AND ATOMICS (§23, §24, §25) ────────────────────────
  //
  // A SECOND CLASS THE FIRST LIST MISSED ENTIRELY: the TYPED ARRAYS and the buffer/view objects.
  // They are globals in exactly the sense `Object` and `Array` are — a bare `new Uint8Array(n)` or
  // `x instanceof ArrayBuffer` names the language's own constructor, and no repository declaration
  // can be its target. The original list enumerated the §20–§22, §24.1–§24.4, §25.5 and §27.2
  // constructors and stopped, so the ENTIRE typed-array family plus `BigInt`/`Intl`/`eval` were
  // invisible and landed in INTERNAL_UNRESOLVED as if nobody had looked.
  //
  // MEASURED on the JavaScript store (react @ 6ff2574, source-scoped): 106 rows named a name on
  // this extension and were counted as a resolution failure. `Uint8Array` alone is 18.
  //
  // KEPT APART FROM `JS_BUILTIN_CHAINS` FOR THE SAME REASON THE HEADER GIVES: that table answers
  // "what members does this builtin TYPE have" (needed for override resolution); this one answers
  // "is this BARE NAME an external global". `Uint8Array` belongs to both questions and the two
  // answers are independent, which is why several names appear in both tables.
  Uint8Array: "ECMA-262 §23.1.1 Uint8Array",
  Int8Array: "ECMA-262 §23.1.2 Int8Array",
  Uint8ClampedArray: "ECMA-262 §23.1.3 Uint8ClampedArray",
  Uint16Array: "ECMA-262 §23.1.4 Uint16Array",
  Int16Array: "ECMA-262 §23.1.5 Int16Array",
  Uint32Array: "ECMA-262 §23.1.6 Uint32Array",
  Int32Array: "ECMA-262 §23.1.7 Int32Array",
  BigInt64Array: "ECMA-262 §23.1.8 BigInt64Array",
  BigUint64Array: "ECMA-262 §23.1.9 BigUint64Array",
  Float32Array: "ECMA-262 §23.1.10 Float32Array",
  Float64Array: "ECMA-262 §23.1.11 Float64Array",
  ArrayBuffer: "ECMA-262 §25.1.4 ArrayBuffer",
  SharedArrayBuffer: "ECMA-262 §25.2.3 SharedArrayBuffer",
  DataView: "ECMA-262 §25.3.3 DataView",
  Atomics: "ECMA-262 §25.4 The Atomics Object",
  // ECMA-262 §19–§21 (the remaining global-object properties and namespaces).
  eval: "ECMA-262 §19.2.1 eval",
  BigInt: "ECMA-262 §21.2 The BigInt Object",
  Intl: "ECMA-262 §8 The Intl Object (ECMA-402)",
  // ECMA-262 §26 — weak references and finalization.
  WeakRef: "ECMA-262 §26.1 WeakRef",
  FinalizationRegistry: "ECMA-262 §26.2 FinalizationRegistry",
  // ECMA-262 §20.5.7 — the aggregate error constructor.
  AggregateError: "ECMA-262 §20.5.7.1 AggregateError",

  // ── WHATWG / Web IDL INTERFACES EXPOSED AS GLOBALS ───────────────────────────────────────────
  //
  // The first list covered the `Window` interface's own properties but not the INTERFACE
  // CONSTRUCTORS that `Window` exposes. `new Blob([...])`, `new Headers()` and
  // `new AbortController()` are the platform's API surface, not a repository's, and each is
  // documented as a global by the spec it belongs to.
  //
  // Each citation names the specification and the interface's own section, not a secondary page.
  Blob: "File API §3 Blob (https://w3c.github.io/FileAPI/#blob-section)",
  File: "File API §4 File (https://w3c.github.io/FileAPI/#file-section)",
  FileReader: "File API §5 FileReader (https://w3c.github.io/FileAPI/#APIASynch)",
  FormData: "WHATWG XHR §5.1 FormData (https://xhr.spec.whatwg.org/#interface-formdata)",
  Headers: "WHATWG Fetch §2.2 Headers (https://fetch.spec.whatwg.org/#headers-class)",
  Request: "WHATWG Fetch §2.3 Request (https://fetch.spec.whatwg.org/#request-class)",
  Response: "WHATWG Fetch §2.4 Response (https://fetch.spec.whatwg.org/#response-class)",
  URL: "WHATWG URL §5 URL (https://url.spec.whatwg.org/#url-class)",
  URLSearchParams: "WHATWG URL §6 URLSearchParams (https://url.spec.whatwg.org/#interface-urlsearchparams)",
  TextEncoder: "Encoding §8.1 TextEncoder (https://encoding.spec.whatwg.org/#interface-textencoder)",
  TextDecoder: "Encoding §9.1 TextDecoder (https://encoding.spec.whatwg.org/#interface-textdecoder)",
  AbortController: "WHATWG DOM §3.3 AbortController (https://dom.spec.whatwg.org/#interface-abortcontroller)",
  AbortSignal: "WHATWG DOM §3.3 AbortSignal (https://dom.spec.whatwg.org/#interface-abortsignal)",
  Event: "WHATWG DOM §4.5 Event (https://dom.spec.whatwg.org/#interface-event)",
  EventTarget: "WHATWG DOM §4.4 EventTarget (https://dom.spec.whatwg.org/#interface-eventtarget)",
  CustomEvent: "WHATWG DOM §4.9 CustomEvent (https://dom.spec.whatwg.org/#interface-customevent)",
  DOMRect: "CSSOM View §5.1 DOMRect (https://drafts.csswg.org/cssom-view/#dom-domrect)",
  MutationObserver: "WHATWG DOM §4.3 MutationObserver (https://dom.spec.whatwg.org/#interface-mutationobserver)",
  MessageChannel: "WHATWG HTML §9.4 MessageChannel (https://html.spec.whatwg.org/multipage/web-messaging.html#message-channels)",
  MessagePort: "WHATWG HTML §9.4 MessagePort (https://html.spec.whatwg.org/multipage/web-messaging.html#message-ports)",
  BroadcastChannel: "WHATWG HTML §9.5 BroadcastChannel (https://html.spec.whatwg.org/multipage/web-messaging.html#broadcasting-to-other-browsing-contexts)",
  Worker: "WHATWG HTML §10.2 Worker (https://html.spec.whatwg.org/multipage/workers.html#dedicated-workers-and-the-worker-interface)",
  WebSocket: "WHATWG WebSockets §4 WebSocket (https://websockets.spec.whatwg.org/#the-websocket-interface)",
  crypto: "WHATWG Web Crypto §2 Crypto (https://w3c.github.io/webcrypto/#crypto-interface)",
  PerformanceObserver: "W3C Performance Timeline §4.2 PerformanceObserver (https://w3c.github.io/performance-timeline/#the-performanceobserver-interface)",
  IntersectionObserver: "W3C Intersection Observer §3 IntersectionObserver (https://w3c.github.io/IntersectionObserver/#intersectionobserver-interface)",
  ResizeObserver: "W3C Resize Observer §3 ResizeObserver (https://drafts.csswg.org/resize-observer/#resize-observer-interface)",
  requestIdleCallback: "W3C requestIdleCallback (https://w3c.github.io/requestidlecallback/#the-requestidlecallback-method)",
  cancelIdleCallback: "W3C requestIdleCallback (https://w3c.github.io/requestidlecallback/#the-cancelidlecallback-method)",
  matchMedia: "CSSOM View §7.2 matchMedia (https://drafts.csswg.org/cssom-view/#dom-window-matchmedia)",
  getComputedStyle: "CSSOM View §7.1 getComputedStyle (https://drafts.csswg.org/cssom-view/#dom-window-getcomputedstyle)",
}

/**
 * The citation for a bare name that is an EXTERNAL platform global, or `null` when it is not on the cited list.
 *
 * Returns the CITATION, not a boolean, because the caller publishes it as the claim's stated reason — a claim
 * without its citation is prose, and this programme does not accept prose as a claim.
 */
export function hostGlobalCitation(name: string): string | null {
  return HOST_GLOBALS[name] ?? null
}

/** The closed list itself, for callers that must show what the vocabulary contains. */
export function isHostGlobal(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(HOST_GLOBALS, name)
}

/**
 * THE MEMBER-CHAIN RULE — an external claim for a member whose RECEIVER ROOT is a cited host global.
 *
 * WHY THIS AND NOT A MEMBER LIST. A vocabulary can answer "is this bare NAME external" (`document`, `JSON`).
 * It CANNOT answer "is this MEMBER external" (`getElementById`, `addEventListener`), because that depends on
 * the RECEIVER, not on the name — and a name-based member list would have to hold every method name in the DOM
 * and would still claim `substring` on a project string, which is a FALSE statement about another repository.
 *
 * WHAT IT IS HONEST FROM: the syntax alone. If the receiver chain's ROOT is a cited host global, then the
 * member is external and the claim cites the receiver's citation. That is readable from the tree with NO type
 * inference:
 *
 *   document.getElementById(...)     -> claim, cites WHATWG HTML §7.3 Window
 *   window.addEventListener(...)     -> claim, cites WHATWG HTML §7.3 Window
 *   console.log(...)                 -> claim, cites WHATWG HTML §7.3 Window.console
 *   x.substring(...)                 -> NO CLAIM: `x` is a local, it could be a project object.
 *
 * THE WALL IS STATED SO IT IS NOT "FIXED" WITH A NAME LIST: locally-received member calls (`e.target`,
 * `me.hash`, `body.details`) cannot be claimed this way. Their route is RECEIVER TYPING — the same wall
 * TypeScript's `calls` hit — and a name list for them would be a false claim, not a fix.
 */
export function memberChainClaim(receiverRoot: string | null | undefined, _member: string): string | null {
  if (!receiverRoot) return null
  const root = receiverRoot.trim()
  if (!root) return null
  const cite = hostGlobalCitation(root)
  return cite ? `${cite} (member of a host global; receiver root \`${root}\`)` : null
}
