// Third file: gives `buildThing` a second declaring file and the project a
// non-symbol declaration so a project-wide read and a path-only read differ.
export function buildThing(): number {
  return 3
}

// A nested class whose method is known by a QUALIFIED name (`Container.run`).
// The qualified-name note form is exercised against this file.
export class Container {
  run(): void {}
}

export const ONLY_GAMMA = "gamma"
