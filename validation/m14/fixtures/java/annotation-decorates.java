// fixture: java/annotation-decorates
// JAVA DECORATES: the clause-6 kind the lane's own declaration recorded as a real GAP. An
// annotation is a TYPE MENTION (`references`, pinned by java/annotation-references) AND it is
// APPLIED to a declaration (`decorates`, source = decorated declaration, target = decorator name).
package decor;

import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;

@Retention(RetentionPolicy.RUNTIME)
@interface Audited {}

@Audited
class Service {
  @Audited
  int count;

  @Audited
  void run() {}

  @Audited
  Service() {}
}

enum Mode {
  @Audited
  ONE
}
