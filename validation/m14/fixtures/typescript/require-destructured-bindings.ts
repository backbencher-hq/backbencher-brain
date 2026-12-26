// Round-2 fixture (TS-B2-007) — a DESTRUCTURED CommonJS require names the module's members.
//
// `const { helper } = require('./lib')` and `const { helper: h } = require('./lib')` bind local
// names to a module's named exports, but the require edge is the whole-module dependency
// (`<leaf>\0<module>:*`, localBinding) so the publisher had no item list to read:
// `metadata.importedBindings` came out `[]` and no store pass could bind the calls. The object
// pattern is now read: `importedBindings` carries the LOCAL names (`helper`, `h`) and the edge
// records the item/local pairs under `metadata.destructured`.
//
// The whole-module forms are the CONTROLS: `const lib = require('./lib')` binds the default
// (no named items), so its importedBindings stays [] — a fix that treated every require as a
// named binding would fail here.

const { helper, other: h } = require('./lib')
const lib = require('./lib')

helper()
h()
lib.helper()
