// Second copy of `duplicate` so a symbol-name filter answers for every file
// that declares the name and a `path` filter can separate the copies.
export function duplicate(): number {
  return 2
}

export class Gadget {
  render(): string {
    return "gadget"
  }
}

export const ONLY_BETA = "beta"
