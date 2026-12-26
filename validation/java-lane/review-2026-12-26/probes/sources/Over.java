package p;
class Base { public String toString() { return "b"; } }
class Sub extends Base {
  @java.lang.Override
  public String toString() { return "s"; }
  @Override
  public String other() { return "o"; }
}
enum Color { RED; @Override public String toString() { return "r"; } }
interface I { default String toString2() { return "d"; } }
