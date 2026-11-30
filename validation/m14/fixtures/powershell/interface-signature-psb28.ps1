# PS-B28 — an interface body is a list of SIGNATURES, and the analyzer published a
# local binding for a parameter of a method that has no body.
#
# The construct: PowerShell 5.0 lets a class implement an interface, and the
# interface declares bodiless signatures:
#
#     interface IShape {
#         [int] Area([int] $scale)
#         [string] Describe()
#     }
#
# The grammar has NO node for this — `interface` parses as a plain `command` and
# the body is recovered as ERROR-wrapped expressions (see PS-A2, which is why
# `implements`/`extends` off this block are keyed on structure). That recovery has
# a second cost nobody had measured: a PARAMETERISED signature arrives at the
# `cast_expression` branch as if it were a typed declaration, so
#
#     contains IShape -> scale                          <- a local in a bodyless type
#     uses     IShape -> IShape.scale                   <- a read of that local
#
# were BOTH published. An interface has no body for a local to live in, and a
# signature's parameter is bound in the CALLEE, which is not this file. So the
# honest record is nothing, and the two rows above are fabrications of exactly the
# kind PS26 removes for a `hidden` member.
#
# What is NOT claimed, and the two are different statements: the interface's
# MEMBERS are still absent from the graph. A property asserts data, a bodiless
# signature asserts a signature. Measured on the whole admitted population: 0
# interface declarations exist, so this whole construct is corpus-unexercised —
# `coverage.corpusUnexercised` names it — and the pin below is the only thing that
# can fail. The `interface` SYMBOL itself is real and stays (PS-A2).
#
# The controls matter as much as the fix: `Impl` is a REAL class whose methods
# have bodies, so its parameter `$scale` and its property `$Radius` must still
# declare and read, and the free function at the bottom pins that an ordinary
# local is unaffected by the signature guard.

interface IShape {
    [int] Area([int] $scale)
    [string] Describe()
}

class Impl : IShape {
    [int] $Radius
    [int] Area([int] $scale) { return $scale * $this.Radius }
    [string] Describe() { return "impl" }
}

function Get-Probe {
    $local = 1
    return $local
}
