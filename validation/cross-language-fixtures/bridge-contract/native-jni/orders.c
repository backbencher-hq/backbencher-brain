#include <jni.h>

JNIEXPORT jint JNICALL Java_com_example_orders_NativeMath_addNumbers(JNIEnv *env, jclass c, jint a, jint b) {
    return a + b;
}
