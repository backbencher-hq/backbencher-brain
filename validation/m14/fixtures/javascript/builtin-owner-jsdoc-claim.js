// BUILTIN-OWNER `uses` CLAIM (JA-068) — a member READ on a builtin the identifier's TYPE names.
//
// The `uses` twin of JA-046's builtin-owner call claim. `/** @param {Array} array */ array.length`
// and `const s = new Set(); s.size` name members of cited ECMA-262 prototypes; the owner is the
// builtin, never a project declaration. A same-file declaration/binding of the builtin name makes
// the claim impossible (the guard refuses it), so a class named `Map` in this file blocks the Map
// claim while the Set one still fires.

/** @param {Array} array */
export function arrayLength(array) {
  return array.length;
}

export function setSize() {
  const s = new Set();
  return s.size;
}

// GUARD: a project class named Map shadows the builtin, so `new Map().size` is NOT claimed.
export class Map {
  has(k) {
    return false;
  }
}

export function shadowedMapSize() {
  const m = new Map();
  return m.size;
}
