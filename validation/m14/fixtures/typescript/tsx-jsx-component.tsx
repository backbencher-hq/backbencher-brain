// tsx-jsx-component — ONE component rule, TWO rows, and the three shapes the two arms
// used to disagree about.
//
// The construct: a capitalized JSX tag is BOTH a `renders` row (this element renders that
// component) and an `instantiates` row (the element creates an instance of it, target = the
// constructor LEAF). Both are read from `jsxComponentTag`, one function, so they cannot
// diverge about WHAT a component is — which is exactly what they did before 2026-12-30.
//
// What is pinned, each beside the forbid that catches the old behaviour:
//   1. a qualified tag (`<Ns.Chart/>`) fires — the bound the doc stated for years was WRONG
//      after JA-004, and a `renders` target must be the FULL written tag.
//   2. a tag whose FIRST character is `_` or `$` is NOT a component: those characters have no
//      lower-case form, so `name[0] === name[0].toUpperCase()` called them components and the
//      `instantiates` arm published targets (`_x`, `$y`) that name no component. The names are
//      DECLARED below on purpose — without a symbol of that name the arm's own `symbolNames`
//      guard suppresses the row and the forbid would pass on the broken build too, which is
//      how a forbid row proves nothing. (Verified: this fixture's forbid rows go RED on the
//      pre-fix analyzer, with those declarations in place.)
//      NOTE the contrast that keeps the rule honest: `<Foo._x/>` is a MEMBER-TAG component
//      whose first segment is capitalized, so it is a component and its leaf IS the target.
//      `_` only disqualifies a tag at the FIRST position.
//   3. `<Holder.Bar/>` and `<Bar/>` are TWO elements: the dedupe key is the written tag, not
//      the leaf, so neither may swallow the other's line.
//   4. module-level JSX gets BOTH rows — the `instantiates` arm used to require an enclosing
//      symbol and published nothing, while `renders` used the `(file)` sentinel.
//   5. the control the relabel already had: a lowercase intrinsic and a fragment fire nothing,
//      and `React.createElement` stays a call.
import React from "react"
import { Ns } from "./ns"

function Bar(): JSX.Element {
  return <div />
}
function Widget(): JSX.Element {
  return <div />
}

const Holder = () => null

// 2: declared so the `instantiates` arm's `symbolNames` guard cannot mask the defect.
const _x = () => null
const $y = () => null

// 4: module-level JSX — no enclosing declaration, so the actor is the file sentinel.
export const Screenshot = <Widget />

// 5: the intrinsic call, which must never become a rendered element.
export const made = React.createElement(Widget, null)

export function App(): JSX.Element {
  return (
    <div>
      <Widget />
      <Ns.Chart />
      <_x />
      <$y />
      <Holder.Bar />
      <Bar />
      <>
        <Widget />
      </>
    </div>
  )
}
