// Round-3 fixture (TS-A3-001) — an enum member read/call on the ENUM RECEIVER itself is proven.
//
// `enum E { A, B }` + `function f(){ return E.A }` carried `typescriptUnresolvedReceiver` and NO
// owner, so the store withdrew the row — even though the enum member `A` is owned by `E` in this
// very file. The class-static branch (`Cls.staticM()`) and the namespace branch (`N.f()`) already
// give the proof; the enum receiver was the one direct member-access shape without it. The
// receiver root must NAME an enum declared in this file AND the enum's own body must declare that
// member (an unknown property keeps no owner and is not marked resolved).
//
// Contract: `E.A` (read) and `E.A.toString()` (call) carry `owner: E`, `ownerEvidence: "enum-static"`,
// and NO `typescriptUnresolvedReceiver` marker. `E.Zzz` (not a declared member) keeps its
// unresolved marker and no owner.

enum Status {
  Active,
  Off,
}

const enum Mode {
  Fast = 1,
}

function readEnum(): Status {
  return Status.Active;
}

function callEnum(): string {
  return Status.Off.toString();
}

function unknownMember(): unknown {
  return Status.Zzz;
}

const modeValue = Mode.Fast;
