int compute_target(int x) {
    return x + 1;
}

int compute_caller(void) {
    return compute_target(41);
}
