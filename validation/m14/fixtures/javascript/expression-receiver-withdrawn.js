// JS-LANE FIX 4 fixture source — the EXPRESSION-receiver wrong-binding defect, found on moment.
//
// `JS_WITHDRAWAL_RECEIVER_TYPES` listed `ternary_expression` but NOT its siblings. A member call on
// a `binary_expression` (or an assignment/function expression) therefore matched no typing arm,
// passed the withdrawal gate, and fell to the NAME MODEL — which binds by name.
//
// MEASURED on moment (776 js files, isolated store) before the fix: 35 `binary_expression`
// receivers, 6 of them BOUND, every one to a symbol in the test suite:
//   `(this._months.isFormat || MONTHS_IN_FORMAT).test(format)` -> a `variable` named `test`
//        in src/test/qunit.js
//   `(string || '').match(...)`                              -> a `method` named `match`
//        in src/test/moment/locale_load_sanity.js
// The written code is a RegExp's `.test` and a String's `.match`; neither can be a project
// declaration. After the fix: 0 bound, 10 withdrawn.
//
// THIS FILE DECLARES `test` AND `match` so the defect reproduces: before the fix the expression
// receivers below bound to these very declarations.

export function test(pattern) { return pattern; }
export function match(value) { return value; }

const MONTHS_IN_FORMAT = /D[oD]?(\[[^\[\]]*\]|\s)+MMMM?/;

// A `binary_expression` receiver: `||` yields one of its operands, which this analyzer does not type.
export function binaryReceiver(obj, format) {
  return (obj.isFormat || MONTHS_IN_FORMAT).test(format);
}

// The same shape with `&&`.
export function binaryAndReceiver(a, b) {
  return (a && b).test("x");
}

// A string-or-'' receiver — the moment shape exactly.
export function fallbackString(string) {
  return (string || "").match(/x/);
}

// An inline function expression used as a receiver.
export function functionReceiver() {
  return function () { return 1; }.call(null);
}
