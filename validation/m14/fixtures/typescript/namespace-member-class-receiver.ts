// Round-3 fixture (TS-A3-008) — a namespace's declared CLASS/INTERFACE/ENUM is a namespace member
// for the receiver proof, exactly as a namespace const/function is.
//
// `namespace Ns { export class Widget {} }` + `new Ns.Widget()` / `extends Ns.Widget` emitted the
// member read with `typescriptUnresolvedReceiver` and NO owner, although the namespace's own body
// declares `Widget`. The namespace member set admitted only `identifier`/`property_identifier`
// name nodes; a class's name node is a `type_identifier`, so the proof never fired for it while
// `Ns.x` on a const did resolve.
//
// Contract: `Ns.Widget` in `new Ns.Widget()` and `extends Ns.Widget` carries `owner: Ns`,
// `ownerEvidence: "namespace"`, and NO unresolved marker. An undeclared `Ns.Missing` keeps the
// unresolved marker and no owner.

namespace Ns {
  export class Widget {
    run(): number {
      return 1;
    }
  }
}

function makeWidget(): void {
  new Ns.Widget().run();
}

class SubWidget extends Ns.Widget {}

function unknownMember(): unknown {
  return Ns.Missing;
}
