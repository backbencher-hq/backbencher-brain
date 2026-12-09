// A name declared ONLY in this file — used to prove path-scoped reachability.
export const OnlyThere = 7

// Same NAME as in src/app.ts, different file: a note written under `Shared`
// with a path must attach to THAT file's copy only.
export function Shared(): string {
  return "other"
}

// Nested: a qualified name the hover selects on.
export class Outer {
  inner(): void {}
}
