// bb_annotations deep-lane fixture (anns1). Owned by this lane only.
//
// Shapes the annotation READ door must distinguish:
//   * a written note's every provenance field survives a round trip
//   * a note written under a QUALIFIED name is found by the SIMPLE name and back
//   * a name-level note (no path) applies wherever its name appears
//   * two files declare the same name, so a path filter must separate them
export class Widget {
  render(): string {
    return "render"
  }

  layout(): string {
    return "layout"
  }
}

export function buildThing(): Widget {
  return new Widget()
}

// `duplicate` is declared in alpha.ts AND beta.ts: a path filter must be able
// to tell the two copies apart.
export function duplicate(): number {
  return 1
}

export const ONLY_ALPHA = "alpha"
