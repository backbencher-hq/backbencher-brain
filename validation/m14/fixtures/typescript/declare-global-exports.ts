// Round-2 fixture (TS-R-032) — `declare global` / `declare module` augmentation exports stay exports;
// a real namespace body stays a boundary.
//
// The wave-8 namespace-boundary fix (TS-A-011 / TS-R-024) stopped `extractExports` descending into a
// namespace body, which is right for `namespace N { export function f(){} }` — f is exported from N,
// not from the module. It ALSO stopped `ambient_declaration`, and the TS differential then reported
// five new MISSING exports on vue-core's `packages/vue/jsx.d.ts`, whose entire surface is
//
//     declare global { namespace JSX { export interface Element extends VNode {} … } }
//
// The TS oracle (`deriveTypeScriptExportTruth` in script/m14/oracles/typescript-imports-truth.ts)
// walks every `export_statement` and derives those names as exports, so an ambient wrapper is NOT a
// namespace boundary. Contract: an augmentation's inner `export` reaches the module surface, while a
// real namespace's inner export does NOT (`forbid` pins the old boundary shape here too).

declare global {
  namespace JSX {
    export interface Element {
      tag: string;
    }
    export interface IntrinsicElements {
      [name: string]: unknown;
    }
  }
}

export interface Local {
  id: number;
}

namespace N {
  export function inner(): void {}
}
