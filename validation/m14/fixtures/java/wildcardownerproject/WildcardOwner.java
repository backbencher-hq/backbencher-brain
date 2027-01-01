// fixture: java/wildcard-owner-claim
// A receiver typed from a TYPE-IMPORT-ON-DEMAND (`import java.util.*;` -> `List`) has no
// single-type import to verify an imported-binding claim against; JLS 7.5.2 makes the wildcard
// import put every accessible top-level type of the package in scope, so the JDK catalog proves
// the owner. NEGATIVE: a type the file declares itself shadows the wildcard (JLS 6.4.1).
package demo;

import java.util.*;

public class WildcardOwner {
    void both(List<String> xs) {
        xs.add("a");
    }
}
