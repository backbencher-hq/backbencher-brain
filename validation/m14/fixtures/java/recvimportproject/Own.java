package recvimportproject;

/**
 * A PROJECT type, imported by the other fixture file as the negative control: `import
 * recvimportproject.Own;` is project code, so the receiver-position import claim must NOT be
 * attached to `own.act()` (the owner channel resolves project types).
 */
public class Own {
  public void act() {
  }
}
