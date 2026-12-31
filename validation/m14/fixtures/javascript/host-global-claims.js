// HOST-GLOBAL EXTERNAL CLAIMS — the claim pass's two proofs and its two negative controls.
//
// THE PASS IS ADDITIVE: it rewrites no target and adds no edge. A `uses`/`calls`/`extends`/
// `references` row whose target is a DOTLESS identifier that the file does not declare may be
// marked `isExternalTarget` ONLY when the closed, cited vocabulary in
// `src/ast/js-builtin-prototypes.ts` proves it: the bare name is a cited host global, or the
// receiver CHAIN'S ROOT is one. Everything else keeps no claim — a marker set is not a guess.
//
// NEGATIVE CONTROL 1 — a LOCAL binding's member call (`local.getElementById`): the receiver is
// a parameter, so the member could be a project object's method. NO claim.
// NEGATIVE CONTROL 2 — a name the FILE declares (`function setTimeout` inside `shadowed`): the
// file's own declaration outranks the platform table and NO claim is made. (The conservatism
// is the safe direction: it can only refuse a claim, never make one.)
//
// JA-045 (2026-12-29) — THE SHADOW TEST IS SITE-SCOPED FOR THE HOST-GLOBAL LIST. A lexical
// binding inside ONE function (`const RegExp = ...` in `withLocalRegExp`) does NOT shadow the
// platform global at ANOTHER function's call site (`RegExp('b')` in `bareRegExp`), so that site
// earns the `host-global-bare` claim. The refusal is still a refusal where it belongs:
//   · NEGATIVE CONTROL 3 — a binding IN SCOPE at the use site (`localArray`'s own `const Array`)
//     keeps the row unclaimed (it is emitted as a local-binding row, `localArray\0Array`).
//   · the RUNTIME/TEST-RUNNER names (`module`, `require`, `describe`, …) and `declaredHere` keep
//     the FILE-WIDE refusal: they are a file's own CommonJS wrapper locals / test-runner globals,
//     not a platform global whose scope is lexical.

function probe(mixed) {
  document.getElementById('x')
  window.addEventListener('resize', handler)
  const theme = document.body.dataset.theme
  JSON.stringify({ theme })
  parseInt('10', 10)
  if (mixed instanceof Date) return theme
  return theme
}

function negative(local) {
  local.getElementById('x')
  return local
}

function shadowed() {
  function setTimeout(fn) { return fn }
  return setTimeout(noop)
}

class ProbeError extends Error {
  constructor(message) { super(message) }
}

// POSITIVE CONTROL 3 (JA-045) — a local lexical binding in ONE function does not shadow the
// platform global at ANOTHER function's call site.
function withLocalRegExp() {
  const RegExp = (source) => source
  return RegExp('a')
}

function bareRegExp() {
  return RegExp('b')
}

// NEGATIVE CONTROL 3 (JA-045) — a lexical binding IN SCOPE at the use site refuses the claim.
function localArray() {
  const Array = (n) => [n]
  return Array(3)
}

// POSITIVE CONTROL 4 (wave-4, 2026-12-31) — a BARE constructor whose name is a cited host global
// is claimed (`new ReferenceError()` -> instantiates -> ReferenceError, host-global-type), the same
// proof the same-site `uses` row already carries. The host arm used to skip `instantiates` whole,
// so this row stayed unclaimed while `new Buffer()` (runtime arm) was claimed.
function throwReference() {
  throw new ReferenceError('x')
}

// NEGATIVE CONTROL 4 — a MEMBER-EXPRESSION constructor is NOT claimed: the emitted target is the
// leaf, and the receiver ns may be a project module that exports a class of that name.
function makeMember(ns) {
  return new ns.ReferenceError('x')
}
