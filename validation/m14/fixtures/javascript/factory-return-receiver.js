// CALL-RESULT RECEIVER TYPING — a call to a SAME-FILE factory that returns `new X()`.
//
// `const a = makeThing(); a.go()` was never typed: the receiver's type was recorded only from
// `new`, assignment, `this`, JSDoc and the class-static/this-alias proofs (ownerEvidence). When the
// factory is declared in THIS file and its body is ONE `return new Thing()`, the returned type is
// stated by the syntax, so the member call carries metadata.owner with ownerEvidence
// "factory-return" (JA-029, 2026-12-26).
//
// The rule is DELIBERATELY NARROW — unique evidence or nothing:
//   · the factory is a SAME-FILE declaration (function, const arrow/function, or an
//     object-literal method called as `maker.create()`);
//   · the body has EXACTLY ONE `return` whose argument is a direct `new X()` / `new ns.X()`;
//   · an indirect factory (`make() { return base(); }`), two returns, an async factory, and a
//     local/imported name that merely shares the factory's name are all REFUSED, so the row
//     stays withdrawn (`javascriptUnresolvedReceiver: true`) rather than guessed.

class Thing {
  go() { return 1; }
}

class Rival {
  go() { return 2; }
}

// 1. POSITIVE: function declaration returning `new Thing()`.
function makeThing() {
  return new Thing();
}
const viaDecl = makeThing();
viaDecl.go();

// 2. POSITIVE: const-bound arrow with a concise `new Thing()` body.
const makeArrow = () => new Thing();
const viaArrow = makeArrow();
viaArrow.go();

// 3. POSITIVE: object-literal method factory, called as `maker.create()`.
const maker = {
  create() { return new Thing(); },
};
const viaMember = maker.create();
viaMember.go();

// 4. NEGATIVE: an INDIRECT factory — its return is a call, not `new`, so nothing is claimed.
function makeIndirect() {
  return baseThing();
}
function baseThing() {
  return new Thing();
}
const viaIndirect = makeIndirect();
viaIndirect.go();

// 5. NEGATIVE: TWO returns state no unique type.
function makeBranchy(flag) {
  if (flag) return new Thing();
  return new Thing();
}
const viaBranchy = makeBranchy(true);
viaBranchy.go();

// 6. NEGATIVE: an ASYNC factory returns a Promise, not the Thing.
async function makeAsync() {
  return new Thing();
}
const viaAsync = makeAsync();
viaAsync.go();

// 7. NEGATIVE: the factory name is shadowed locally, so the module-scope factory must not answer.
function shadowing() {
  const makeThing = () => ({ go() { return 3; } });
  const local = makeThing();
  local.go();
}

// 8. NEGATIVE: a `new` whose constructor is `this.X` is dynamic, not a stated type.
function makeDynamic() {
  return new this.Thing();
}
const viaDynamic = makeDynamic();
viaDynamic.go();
