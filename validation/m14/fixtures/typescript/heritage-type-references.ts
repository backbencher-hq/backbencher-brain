// Round-4 fixture (TS-R-048) — an interface's `extends` base and an IMPORTED class `implements`
// base are type MENTIONS, and the oracle derives them as type rows.
//
// Measured on the 30-file differential (TS-R-048): `interface FormProps extends FormMetaProps`
// (element-plus form.ts) and `interface DialogProps extends DialogContentProps` (dialog.ts) emit
// the `extends` edge but NO type reference, while the references oracle derives
// `references FormProps -> FormMetaProps` and `uses FormProps -> FormMetaProps` for an in-file
// base (the interface is a declaration-owned type surface) and `references` alone for an imported
// base. `class C implements I` where I is IMPORTED derives `references C -> I` and the analyzer
// emitted nothing (the usage pass requires the target to be declared in the file).
//
// Contract:
//   - interface extends an IN-FILE base: `references A -> B` (heritage_type) AND `uses A -> B`
//     (declaredTypeRole, the declaration-owned pair the fixtures pin);
//   - interface extends an IMPORTED base: `references A -> B` only (`uses` requires resolution);
//   - class implements an IMPORTED base: `references C -> I`;
//   - class implements an IN-FILE base: `uses C -> I` only (the usage pass's isTypeReference row;
//     the oracle derives no `references` row there — function-scoped one-label surface).

interface LocalBase {
  base(): void
}

interface LocalDerived extends LocalBase {
  own(): void
}

import type { RemoteBase } from './remote-base'
import type { RemoteContract } from './remote-contract'

interface RemoteDerived extends RemoteBase {
  own(): void
}

class LocalImpl implements LocalBase {
  base(): void {}
}

class RemoteImpl implements RemoteContract {
  run(): void {}
}
