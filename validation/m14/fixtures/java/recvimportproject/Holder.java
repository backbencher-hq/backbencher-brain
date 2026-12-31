package recvimportproject;

/**
 * A PROJECT type with a nested type, imported by the other fixture file as `import
 * recvimportproject.Holder.Inner;` — the nested-type negative: the exact path is not a project
 * type key (the project index files the nested type under the package, not the outer type), so
 * the prefix test on the outer `recvimportproject.Holder` is what keeps the claim off `inner.run()`.
 */
public class Holder {
  public static class Inner {
    public void run() {
    }
  }
}
