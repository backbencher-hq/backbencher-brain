// XL-10 NEGATIVE CONTROL: a bare-name collision with NO evidence.
//
// `handler` exists in both files with no import and no module specifier linking them, so the
// only thing that could bind them is the shared name. That is exactly the population the gate
// must refuse (this repo has 796 rows of this shape, bound to throwaway probe scripts).
//
// The javascript side declares `handler` too, so a name-only resolver WILL bind it. The gate
// must withdraw that binding because no mechanism names how the boundary was crossed.
export function run(): string {
  return handler("x")
}

function handler(arg: string): string {
  return `ts:${arg}`
}
