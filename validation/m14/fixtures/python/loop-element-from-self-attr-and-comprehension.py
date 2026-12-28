"""R4-02: typed loop elements from annotated container attributes and comprehension
element typing. `self.items: list[Order]` (any method or class body) types `for o in
self.items` (annotation-element), and `[c.ship() for c in self.items]` binds the
comprehension target the same way. The container's OWN member access keeps no owner."""


class Order:
    def ship(self):
        return 1


class Service:
    def __init__(self):
        self.items: list[Order] = []
        self.orders: tuple[Order, ...] = ()

    def go(self):
        for a in self.items:
            a.ship()
        for b in self.orders:
            b.ship()
        return [c.ship() for c in self.items]

    def add(self, x):
        self.items.append(x)
        return self.items[0]
