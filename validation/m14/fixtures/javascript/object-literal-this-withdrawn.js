// JS-LANE FIX 5 fixture — a row that SAYS "receiver not typable" must also WITHDRAW.
//
// THE DEFECT: the `receiver-not-typable` branch of the receiver-typing chain wrote its reason and
// returned WITHOUT setting `javascriptUnresolvedReceiver`. The store's withdrawal query selects rows
// by that key alone (src/ast/member-owner-resolution.ts), so such a row declared "I could not type
// this receiver" and was then bound by the NAME MODEL anyway.
//
// MEASURED on external corpora before the fix, whole store: moment 724, react 164, lodash 69,
// express 3 bound rows carrying this reason. The dominant shape is `this` inside an OBJECT LITERAL
// method — a class body binds `this`, an object literal's does not:
//
//   // moment's locale/es-do.js
//   calendar: {
//     sameDay: function () {
//       return '[hoy a la' + (this.hours() !== 1 ? 's' : '') + '] LT';
//     },
//   }
//
// `this.hours()` there bound to the `hours` VARIABLE in src/lib/duration/get.js — a makeGetter's
// field in a different module answering a call on a locale object's dynamic `this`.
//
// THIS FILE declares `hours` and `push` so the defect reproduces: before the fix, the object-literal
// `this` calls below bound to these very declarations.

export const hours = 0;
export function push(x) { return x; }

// An object literal method: its `this` is the object, which is NOT a class body, so
// `enclosingThisClass` correctly returns nothing and the receiver cannot be typed.
export const locale = {
  sameDay: function () {
    return this.hours() !== 1 ? "s" : "";
  },
  queue: function (x) {
    return this.push(x);
  },
};
