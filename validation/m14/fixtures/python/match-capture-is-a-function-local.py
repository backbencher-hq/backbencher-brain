"""R4-04: a `match`/`case` capture binds in the enclosing FUNCTION scope, exactly as a
`for` target does. A callee named by a capture (`case x:` then `x(1)`) is therefore
`local-callee` with the local-binding claim, never `bare-name-callee` — that reason
claims the name belongs to no local scope, which is false here."""


def dispatch(payload):
    match payload:
        case [x]:
            return x(1)
        case {"key": v}:
            return v(2)
    return None
