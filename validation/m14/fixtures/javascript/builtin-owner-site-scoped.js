// BUILTIN-OWNER CLAIM IS SITE-SCOPED (JA-072, 2027-01-01).
//
// The builtin-owner arm used a FILE-WIDE binding test: `lodash.js:1453` declares
// `var Array = context.Array, Function = context.Function, Object = context.Object` inside ONE
// function (`runInContext`), and that single function suppressed all 162 builtin-owner claims in
// the file (`Array.length` 86, `Function.apply/call` 18, `Object.*` 41) — even at sites that do
// NOT see the binding. The arm now asks the LEXICAL scope at `claimSiteStartIndex` (the same
// `boundAtSite` rule the host-global arms use): a site inside the shadowing function still
// refuses; a site outside it claims.
//
// `Function` is also a cited builtin now (ECMA-262 §20.2.3): a `{Function}`-typed receiver's
// `apply`/`call`/`bind` are Function.prototype members.

/** @param {Array} array */
export function arrayLength(array) {
  return array.length;
}

/** @param {Function} fn */
export function callThrough(fn) {
  return fn.apply(null, []);
}

// NEGATIVE CONTROL: a function-local shadow is IN SCOPE at its own call site — no claim.
export function shadowedArray(array) {
  var Array = { sort() { return 0; } };
  return array.sort();
}
