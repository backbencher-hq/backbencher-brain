// DOTTED TARGET THROUGH AN IMPORT-BOUND RECEIVER (JA-067) — `extends ns.Base` / `<Ns.Chart/>`.
//
// A dotted target whose first segment is an import binding of the file is a module-member
// reference. The planner now follows the module's surface (and re-export / star redistribution)
// and resolves the leaf inside THAT module; when the module does not publish the member it
// detaches with `bindingPolicy: refused-dotted-receiver-not-exported` so the leaf strategy cannot
// bind an unrelated same-named declaration (before: `extends ns.Base` -> `Base@decoy.js`).
//
// The import paths are resolved only at the store level, so this fixture pins the EMISSION shape:
// the extends target is the dotted `ns.Base` spelling and the namespace import carries the
// binding. The end-to-end resolution is pinned by script/m14/verify-js-binding-resolution.ts.

import * as ns from './lib/mod.js';

export class Derived extends ns.Base {}

export function render() {
  return null;
}
