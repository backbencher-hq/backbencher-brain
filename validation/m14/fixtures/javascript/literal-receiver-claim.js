// JS-LANE FIX 3 fixture source (arm B: the CLAIM) — the positive half of the literal-receiver fix.
//
// This file declares NONE of the member names it calls, so the claim pass is free to speak. That is
// the shape exercise: a literal's member is the builtin prototype's member, which is a
// SYNTAX-TO-FACT proof (a string literal IS a String), not an inference about a receiver.
//
// It is deliberately separate from `literal-receiver-is-builtin-proto.js` because the claim pass
// REFUSES to claim any target the same file declares — correct, and the reason the two arms are
// pinned in two files rather than one.

export function stringReceivers() {
  return "abc".padStart(5) + "abc".toUpperCase() + "abc".includes("b");
}

export function arrayReceivers() {
  return [3, 1, 2].sort().join("-");
}

export function templateReceiver(v) {
  return `ab${v}`.slice(0, 2);
}

// An UNKNOWN member on a literal is NOT claimed: the member must be in the cited prototype table.
// `notAStringMember` is not a String member, so the row keeps its withdrawal and makes no claim —
// the guard that stops the claim class from blessing by association.
export function unknownMemberStaysUnclaimed() {
  return "abc".notAStringMember();
}
