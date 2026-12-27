// A-007: record and enum implicit JDK overrides carry their JLS declaring type.
record Point(int x, int y) {
    public String toString() {
        return x + "," + y;
    }
}

enum Color {
    RED;

    public String toString() {
        return "red";
    }
}
