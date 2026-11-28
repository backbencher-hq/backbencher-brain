// TOP-LEVEL VARIABLE CLASSIFICATION — each declaration's OWN modifiers.
//
// A top-level variable is NOT wrapped in a `declaration` node: `late int x = 0;` is
// `late`(anonymous token) + `type_identifier(int)` + `initialized_identifier_list` as
// separate children of `program`. Modifier detection scanned the list and then its PARENT —
// the whole program — so one `final`/`const` anywhere marked EVERY top-level variable final
// and const. Measured on this shape: `late int x`, `final y`, `const z` and `var w` all
// published as `constant` with `isFinal:true, isConst:true`.
//
// The window is the modifier/type run written immediately before the declaration's list.
late int x = 0;
final y = 1;
const z = 2;
var w = 3;
