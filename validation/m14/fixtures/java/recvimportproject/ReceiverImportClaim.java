package recvimportproject;

import java.util.List;
import org.eclipse.swt.widgets.Text;
import recvimportproject.Own;
import recvimportproject.Holder.Inner;

/**
 * THE RECEIVER-POSITION IMPORT CLAIM FOR JAVA — the indexed half (wave-4 review, 2026-12-29).
 *
 * POSITIVE: `import org.eclipse.swt.widgets.Text;` is a single-type import of an EXTERNAL type
 * (the complete project index declares no `org.eclipse.swt.widgets.Text`), so:
 *   - the `imports` edge publishes the EVIDENCE the arbiter verifies the claim against
 *     (`metadata.importedBindings: ["Text"]` + `metadata.module: "org.eclipse.swt.widgets.Text"`);
 *   - the `calls` row for `outputFolderText.getText()` carries the CLAIM
 *     `metadata.receiverImport = { specifier, binding }` (+ the flat mirrors), which the arbiter
 *     verifies against that evidence and reports as `bindingVerified` (bindOK — never resolved).
 * The member read `outputFolderText.visible` carries the same claim (a `uses` field access).
 *
 * NEGATIVES (fail-closed guards):
 *   - `import recvimportproject.Own; Own own; own.act();` — the project OWNS the type; the owner
 *     channel resolves project types, so no evidence and no claim may be attached.
 *   - `import recvimportproject.Holder.Inner; Inner inner; inner.run();` — a nested PROJECT type;
 *     the prefix test on the outer `recvimportproject.Holder` refuses the claim.
 *   - `import java.util.List; List<String> list; list.size();` — a JVM type: the owner channel
 *     still declines it (ownerAbsent), but the import path is `java.util.List` under the reserved
 *     JVM root — the claim is emitted, and this row pins that a JVM-imported owner is claimed too.
 *
 * JAVA-W4-C-006 — IMPLICIT `java.lang` OWNERS (JLS 7.3): `StringBuilder sb; sb.append(...)` and
 * `String s; s.length()` have NO import edge (java.lang.* is implicitly imported into every
 * compilation unit), so the claim carries the synthesised specifier `java.lang.<Owner>`. The
 * verifier treats `java.lang.<X>` as implicitly imported. Negative: a file-local class named
 * `StringBuilder` shadows it, so no claim is emitted for the shadowed receiver.
 */
public class ReceiverImportClaim {
  private Text outputFolderText;
  private Own own;
  private Inner inner;
  private List<String> list;
  private StringBuilder builder;
  private String label;

  boolean visible() {
    outputFolderText.getText();
    boolean v = outputFolderText.visible;
    own.act();
    inner.run();
    builder.append("x");
    int n = label.length();
    return v && list.size() > 0 && n > 0;
  }

  static class StringBuilder {
    void append(String s) {
    }
  }
}
