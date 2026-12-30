"""R4-A05: `__slots__ = ("a", "b")` declares the slot names as CLASS ATTRIBUTES.
CPython's own citation: `vars(C)` for a slots-only class contains `a`, `b` and
`__slots__`, and a `self.a` read resolves through the slot descriptor. The analyzer
published only `__slots__` itself; the declared names are published now as `property`
members at the slot string's own line. A non-literal element (a computed name)
proves nothing and is skipped."""


class SlotsOnly:
    __slots__ = ("a", "b")

    def read(self):
        return self.a


class SlotsSingle:
    __slots__ = "only"


class SlotsList:
    __slots__ = ["x", "y"]


class SlotsComputed:
    __slots__ = ("const", SOME_NAME)
