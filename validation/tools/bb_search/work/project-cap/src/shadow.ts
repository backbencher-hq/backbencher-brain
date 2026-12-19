// SRCH-011 giant-path fixture. This project is 26,000 symbols, so content search
// takes the BOUNDED path — the one where a name match used to short-circuit the
// four-field needle phase. `shadowTargetEntry` matches by NAME; `bodyCarrier`'s
// name does not contain the token at all, only its body does.
export function shadowTargetEntry(): number {
  return 1
}

export function bodyCarrier(): number {
  const shadowTarget = 7
  return shadowTarget
}
