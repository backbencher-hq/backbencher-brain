// A class that declares its members the ES5 way: the constructor ASSIGNS them.
// Every `this.<name> = ...` below is a member of the class, so the class must
// publish it; a member that is ALSO declared as a field must be published once,
// by the field (no duplicate), and an assignment to a plain object is not a
// class member at all.
class Widget {
  constructor(el) {
    this._root = el
    this._open = false
  }

  open() {
    this._open = true
    return this._root
  }

  // a field the class DECLARES: the field owns the name, the constructor's
  // assignment to the same name must not publish a second symbol
  count = 0
  bump() {
    this.count += 1
    return this.count
  }
}

// CONTROL: `this` outside a class is not a class member
function loose() {
  this.notAMember = 1
  return this.notAMember
}

// CONTROL: a member assigned on another object is that object's member, not Widget's
function elsewhere(w) {
  w.external = 2
  return w.external
}

const w = new Widget(null)
w.open()
w.bump()
loose()
elsewhere(w)
