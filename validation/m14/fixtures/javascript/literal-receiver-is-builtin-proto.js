// JS-LANE FIX 3 fixture source (arm A: the WITHDRAWAL) — authored from the external-corpora
// measurement and reduced to its smallest shapes.
//
// The analyzer's receiver-typing arms handle `new`, `this`, a cast and an identifier. A LITERAL
// receiver matched none of them, and the literal's node types were missing from
// JS_WITHDRAWAL_RECEIVER_TYPES, so the row fell through to the NAME MODEL. The name model binds by
// name, so in lodash `[1, 2, 3].join()` bound to lodash's OWN `join` FUNCTION and
// `" meta ".indexOf(…)` bound to lodash's `indexOf` FUNCTION. Measured on lodash before the fix:
// 49 wrong bindings (join 16, concat 13, indexOf 12, slice 4, split 2, replace 1, forEach 1);
// on express: 5 (join 5). After: 0 on both.
//
// THIS FILE DECLARES THOSE NAMES ON PURPOSE, so it reproduces the defect exactly: before the fix
// each literal call site would bind to the local declaration below it, which is FALSE — a literal's
// member is the builtin prototype's member, never this file's function.
//
// A same-file declaration is why the row must still be WITHDRAWN even though the positive external
// claim is (correctly) suppressed here: the claim pass refuses to claim any target this file
// declares, so the withdrawal is the half that does the work in this shape. The CLAIM arm is
// pinned separately in `literal-receiver-claim.js`.

export function join(sep) { return sep; }
export function concat(xs) { return xs; }
export function indexOf(x) { return x; }
export function slice(x) { return x; }
export function padStart(x) { return x; }

// STRING LITERAL receiver — a string literal IS a String (syntax fact).
export function stringLiteralReceiver() {
  return "abc".indexOf("b") + "abcdef".slice(1, 3);
}

// ARRAY LITERAL receiver — an array literal IS an Array.
export function arrayLiteralReceiver() {
  return [1, 2, 3].join("-") + [4].concat([5]).length;
}

// TEMPLATE LITERAL receiver — still a String by ECMA-262 §13.2.8.
export function templateLiteralReceiver(v) {
  const s = `x${v}`;
  return s.length
}

// NUMBER LITERAL receiver — a number literal IS a Number.
export function numberLiteralReceiver() {
  return (255).toString(16);
}

// The CONTROL: a plain identifier receiver still binds normally, so the withdrawal has not been
// over-applied to the shapes that CAN be resolved by name.
export function identifierControl(sep) {
  return join(sep);
}
