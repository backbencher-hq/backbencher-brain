/**
 * Handles a request end to end.
 * Also mentions serialize helpers for docstring probing.
 */
export function handleRequest(): string {
  return "ok"
}

export function handleResponse(): string {
  return "ok"
}

export function duplicateName(): number {
  return 1
}

export class RequestHandler {
  run(): void {}
}

export function bodyOnlyHost(): number {
  const bodyOnlyNeedle = 42
  return bodyOnlyNeedle
}

export const get_user = 1
export const getXuser = 2

export function UNICODE_ΣΊΣΥΦΟΣ(): string {
  return "greek"
}

// SRCH-011 gate fixture: a NAME match for "shadowTarget" (so the name phase
// fills the candidate set) and a DIFFERENT symbol whose BODY contains the same
// token while its own name does not. Without the four-field phase the second
// symbol is unreachable, which is exactly the pre-fix behaviour.
export function shadowTargetEntry(): number {
  return 1
}

export function bodyCarrier(): number {
  const shadowTarget = 7
  return shadowTarget
}
