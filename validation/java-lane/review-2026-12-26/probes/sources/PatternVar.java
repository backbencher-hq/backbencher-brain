package p;
class Box { void act() {} }
class Use {
  void work(Object o) {
    if (o instanceof Box b) {
      b.act();
    }
  }
}
