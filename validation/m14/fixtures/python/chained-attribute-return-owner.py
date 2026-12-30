"""R5-A04: a chained call on a TYPED receiver root resolves through the root's class —
`ctor.create().render()` where `ctor: Factory` and `Factory.create` has `-> Widget`.
The same return-annotation map that types `v = ctor.build()` types the chain."""


class Widget:
    def render(self):
        return 1


class Factory:
    @classmethod
    def create(cls) -> Widget:
        return Widget()

    def build(self) -> Widget:
        return Widget()


def f(ctor: Factory, f2):
    ctor.create().render()
    v = ctor.build()
    v.render()
    ctor.build().render()
    f2.create().render()
    x = Factory()
    x.create().render()
    x.build().render()
