package lib;

public class Thing {
    public int computeTotal(int[] items) {
        int t = 0;
        for (int i : items) t += i;
        return t;
    }
    public static final String ONLY_JAVA = "java";
}
