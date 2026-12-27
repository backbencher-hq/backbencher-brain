// Round-3 fixture (TS-A3-010) — a QUALIFIED type/constructor name (`Ns.W`, `Ns.I`) states the
// receiver's type by its leaf, exactly as the unqualified spelling does.
//
// `const w = new Ns.W()` / `x: Ns.I` / `new Ns.W().run()` state a receiver type, but the
// qualified name is a `member_expression` (for `new`) or a `nested_type_identifier` (for an
// annotation), and `typeLeafName` accepted only `identifier`/`type_identifier` at its leaf. So
// every qualified type annotation and qualified `new` left the local with NO receiver type:
// `w.run()` and `x.a` carried `typescriptUnresolvedReceiver` while `new W()` / `x: I` resolved.
//
// Contract: `w.run()`, `x.a` and `new Ns.W().run()` carry the LEAF owner (`W` / `I`) with its
// stated evidence and no unresolved marker. A qualified name whose leaf is not declared here
// keeps the unresolved marker (the proof bound).

namespace Domain {
  export interface Item {
    id: number;
  }

  export class Worker {
    run(): number {
      return 1;
    }
  }
}

function viaQualifiedNew(): number {
  const w = new Domain.Worker();
  return w.run();
}

function viaQualifiedNewDirect(): number {
  return new Domain.Worker().run();
}

function viaQualifiedAnnotation(x: Domain.Item): number {
  return x.id;
}

function viaQualifiedLocal(): number {
  const item: Domain.Item = { id: 1 };
  return item.id;
}
