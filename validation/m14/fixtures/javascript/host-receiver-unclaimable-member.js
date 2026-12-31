// HOST-GLOBAL RECEIVER WHOSE MEMBER IS NOT CLAIMABLE (wave-4, 2026-12-31).
//
// The withdrawal marker (`javascriptUnresolvedReceiver`) is suppressed for a host-global receiver
// ONLY when the claim pass can cite its member — a HOST_GLOBALS root (`document`, `window`,
// `console`). A RUNTIME-global receiver (`require`, `process`, `Buffer`) has NO member citation
// (the runtime list's header states its members are deliberately not claimed), so the row must be
// WITHDRAWN with its named reason; otherwise the name pass binds the leaf by name. Measured on
// lodash: `require.resolve('x')` (test/test.js:230) bound to the project's `resolve` function
// (test-fp.js:1007) by r2-bare-name.

export function hostClaimable() {
  document.addEventListener('x', () => {});
  return console.log('y');
}

export function runtimeReceiverMembers() {
  const a = process.argv.slice(1);
  const b = Buffer.from('q');
  return [a, b];
}
