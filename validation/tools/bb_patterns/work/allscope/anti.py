def over_parameterised(a, b, c, d, e, f, g, h):
    total = 0
    for i in range(a):
        if i % 2 == 0:
            for j in range(b):
                if j % 3 == 0:
                    for k in range(c):
                        if k % 5 == 0:
                            for l in range(d):
                                if l % 7 == 0:
                                    total += 1
    return total

class Everything:
    def a(self): return 1
    def b(self): return 2
    def c(self): return 3
    def d(self): return 4
    def e(self): return 5
    def f(self): return 6
    def g(self): return 7
    def h(self): return 8
    def i(self): return 9
    def j(self): return 10
    def k(self): return 11
    def l(self): return 12

def used():
    return over_parameterised(1,2,3,4,5,6,7,8) + Everything().a()
