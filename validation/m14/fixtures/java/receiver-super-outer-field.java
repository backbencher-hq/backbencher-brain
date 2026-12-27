// fixture: java/receiver-super-outer-field
// JLS 15.11.2 / 15.8.4: a field reached through `super.field` or `Outer.this.field` has the
// field's declared type. The owner of the call on that field is that declared type.
package recv;

class Widget {
  void paint() {}
}

class Base {
  Widget w;
}

class Child extends Base {
  void superField() {
    super.w.paint();
  }
}

class Outer {
  Widget x;

  class Inner {
    void outerThisField() {
      Outer.this.x.paint();
    }
  }
}
