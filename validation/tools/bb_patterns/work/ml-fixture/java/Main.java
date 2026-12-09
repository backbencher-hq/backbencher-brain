public class Main {
    static int usedMethod() { return 1; }
    static int deadFunction() { return 2; }
    static class Helper {
        int run() { return 3; }
    }
    public static void main(String[] args) {
        System.out.println(usedMethod());
        System.out.println(new Helper().run());
    }
}
