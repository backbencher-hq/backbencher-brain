// Round-2 fixture (TS-A2-003) — a statement-level function OVERLOAD GROUP is ONE declaration.
//
// The class path already rules this way: `extractClass` pre-scans its body and keeps only the LAST
// declaration of each method name, so `class A { m(a: string): void; m(a: number): void; m(a: any) {} }`
// has ONE `m` symbol, ONE `contains` row and ONE `overrides` pairing. The statement-level path had no
// equivalent, and a probe (r2-overloads.ts) measured the defect on every shape:
//
//     export function parse(a: string): number;
//     export function parse(a: number): string;
//     export function parse(a: any): any { return a }
//
// emitted THREE `parse` symbols, THREE `exports (file)->parse` rows and — in a namespace — THREE
// `contains` rows for one declaration. Contract: ONE symbol, ONE export row, ONE contains row, and
// the kept declaration is the implementation (its body carries the call edges). The `.d.ts` form
// (signatures only, no implementation) keeps its LAST signature.
//
// Authored before the fix; the exact-count pins are what fail pre-fix.

export function parse(value: string): number;
export function parse(value: number): string;
export function parse(value: unknown): number | string {
  return typeof value === "number" ? helper(String(value)) : 1;
}

export default function overloaded(a: string): number;
export default function overloaded(a: number): number;
export default function overloaded(a: unknown): number {
  return 1;
}

declare function ambientOnly(a: string): void;
declare function ambientOnly(a: number): void;

function helper(text: string): number {
  return text.length;
}
