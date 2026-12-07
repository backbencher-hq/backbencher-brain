// JS-LANE FIX 2 fixture source — authored from the measured defect, before the fix is measured
// again on the corpus.
//
// The bare-identifier READ site used to stamp `isFieldAccess: true` on every row it emitted. That
// marker is the family's statement "a MEMBER was written at this site", and two consumers act on
// it: `parallel-indexer.ts:4171` refuses the name binding for every row carrying it, and
// `pool-worker.ts:1403` reads it as written-site evidence. The site's own gate already refuses an
// identifier whose parent is a member_expression, so the marker was FALSE on the rows it stamped —
// on this repository's 117 javascript files it was false on 2,664 of the 2,822 rows (measured from
// the tree, `.tmp-js-lane/positions.py`).
//
// This file writes one read of each shape the site handles. The member reads at the bottom are the
// CONTROL: they must keep the marker, because for them it is true.

const config = { count: 0 };

// A for-in/of HEADER IS A LEXICAL BINDING (ECMA-262 §14.7.5.6). The grammar writes this header as
// a bare `identifier`, not a declarator, so the binding model used to miss it — 374 such headers on
// this repository's own corpus (`.tmp-js-lane/loophole.py`). The read of `e` below MUST carry the
// local-binding claim; the read of `xs` is a genuine program-scope read and must not.
export function loopHeader(xs) {
  for (const e of xs) {
    config.count += e;
  }
}

// A catch parameter is a binding, and its read IS a local binding.
export function catcher() {
  try {
    loopHeader([1]);
  } catch (err) {
    return err;
  }
  return 0;
}

// A plain parameter read.
export function paramRead(value) {
  return value;
}

// A member read — the marker is TRUE here and must stay.
export function memberRead(box) {
  return box.count + config.count;
}
