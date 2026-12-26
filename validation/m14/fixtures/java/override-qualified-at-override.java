// A-008: a fully-qualified @java.lang.Override is an explicit override, so the
// guess tier applies to an external parent exactly as it does with @Override.
class QualifiedOverride implements java.util.Comparator<String> {
    @java.lang.Override
    public int compare(String a, String b) {
        return 0;
    }
}
