// `o.value.parseUserInput!(v)` — the `!` is a TYPE assertion on the CALLEE, not on the receiver.
//
// The grammar wraps the whole member chain in `non_null_expression`, so the callee node is no
// longer a `member_expression` at all. `calleeLeafName` unwrapped only `parenthesized_expression`,
// so it returned null and the EDGE WAS DROPPED — a silently missing call, which is the one shape
// no gate can see: the row is absent, so nothing disagrees with anything.
//
// MEASURED (2026-12-02, pass 3, element-plus): this was the lane's last residual row —
// `packages/components/time-picker/src/common/picker.vue:556`, 1 MISSING of 484 — and it was the
// ANALYZER's, not the oracle's.
//
// The three shapes below isolate it. All three must publish a call to `run`.
//
// The rule is `unwrapReceiverWrapper`'s own (`:838`): "a parenthesis and a `!` are wrappers that
// do not change what the receiver IS." A CAST is deliberately NOT unwrapped — `(value as Alpha).run()`
// states a type, and stripping it would re-derive the type from the operand, which is backwards.

declare const opts: { value: { run(n: number): void } }

export function bangOnLeaf(): void {
  opts.value.run!(1)
}

export function noBang(): void {
  opts.value.run(2)
}

export function bangOnReceiver(): void {
  opts!.value.run(3)
}
