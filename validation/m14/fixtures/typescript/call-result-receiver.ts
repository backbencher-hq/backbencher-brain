// THE CALL-RESULT RECEIVER (C11, 2026-11-26).
//
// A receiver whose type is a CALLEE'S RETURN cannot be typed by this pass unless that callee
// is declared in THIS file with a return annotation. The previous code asked three narrow
// questions — is the name file-bound, is it imported, is the receiver a call result — and
// every shape it did not enumerate fell through to the store's NAME model, which bound at 0.9
// confidence to whichever same-named member won the tie-break.
//
// MEASURED on a three-file repro, all binding to `other.ts:run` in a file the caller never
// imports: `b.get().run()`, `JSON.parse("{}").run()`, `arr[0].run()`, `(b.get() as any).run()`,
// `[b.get()][0].run()`.
//
// The contract is now stated once and generally: a MEMBER call whose receiver type was not
// PROVEN is WITHDRAWN (`typescriptUnresolvedReceiver`), never guessed. `Other` exists so the
// name `run` is genuinely ambiguous and the name model has something wrong to pick.
class Other {
  run() {
    return "other";
  }
}

declare const b: { get(): unknown };
declare const arr: unknown[];

// NOT PROVABLE — every one of these must be withdrawn rather than guessed.
export function viaUnknownCall() {
  return b.get().run();
}

export function viaJsonParse() {
  return JSON.parse("{}").run();
}

export function viaSubscript() {
  return arr[0].run();
}

export function viaCastOfCall() {
  return (b.get() as any).run();
}

// PROVABLE — a same-file factory with an annotated return still resolves (evidence `factory`).
class Widget {
  run() {
    return "widget";
  }
}
function makeWidget(): Widget {
  return new Widget();
}
export function viaLocalFactory() {
  return makeWidget().run();
}

export { Other };
