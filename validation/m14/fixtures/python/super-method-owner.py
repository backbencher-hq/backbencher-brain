"""`super().member` names a class this FILE declares, so the edge can carry an owner.

WHY THIS EXISTS. `super()` is not a value the analyzer is handed — it is an instruction to
continue the method-resolution order AFTER the enclosing class — so the member a `super()` call
names is decided by the hierarchy, and within one file that hierarchy is complete and closed.
Without the owner the edge's target is a bare method name every class in the project declares and
the store cannot bind it; with it the row resolves to the class that declares the member.

THE POPULATION THIS ADDRESSES, measured over the admitted corpus: 2,198 explicit dunder-member
calls (`.{__name__}(`), of which 1,322 are `super().__init__(`; `super().` in any spelling is
2,807 sites. Every one of them produced NO edge at all before this rule, for two separate
reasons that had to be fixed together: the dunder callee filter, and the absence of any owner for
a `super()` receiver.

THE THREE REFUSALS PINNED BELOW, each in the safe direction:
  * a base written QUALIFIED (`unittest.TestCase`) names another module, so its members are unread
    and it is never named as an owner — `External.setUp` keeps its edge with NO owner;
  * a member no in-file class in the chain declares gets NO owner (`super().missing`);
  * `self.__class__()` is refused entirely: `__class__` is provided by the interpreter and
    declared by nothing, so an owner-carrying row for it would make the store withdraw the name
    binding and then decline — a lost edge dressed as a new one.
"""

import unittest


class Root:
    def __init__(self, value):
        self.value = value

    def describe(self):
        return f"root:{self.value}"

    def __clause_element__(self):
        return self.value


class Mid(Root):
    def __init__(self, value):
        super().__init__(value)

    def describe(self):
        return "mid:" + super().describe()


class Leaf(Mid):
    def __init__(self):
        super().__init__(1)
        self.__class__()

    def describe(self):
        return super(Mid, self).describe()


class TestCase:
    """A LOCAL namesake of the stdlib spelling, so the QUALIFIED-base refusal is falsifiable.

    Without this class the refusal cannot be observed: `declFor("TestCase")` finds no in-file
    declaration either way, so a mutant that dropped the `b.qualified` guard would still name
    nothing and would read as an EQUIVALENT mutant (weaker: it survived a suite that could not
    see it). With it, a rule that walked a qualified base would bind `External.setUp` to THIS
    class, which is exactly the fabrication the guard forbids.
    """

    def setUp(self):
        return None


class External(unittest.TestCase):
    def setUp(self):
        super().setUp()

    def missing(self):
        return super().not_declared_anywhere()


class GrandBase:
    def only_grand(self):
        return "grand"


class SkippingBase(GrandBase):
    """Declares NOTHING itself, so `super().only_grand()` from `Deep` must CHAIN.

    This is the population the chain walk exists for: the MRO successor that declares the member
    is not a direct base, and a one-level rule would find no owner and silently drop the row.
    """


class Deep(SkippingBase):
    def call(self):
        return super().only_grand()
