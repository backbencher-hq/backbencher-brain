pub fn compute_target(x: i32) -> i32 {
    x + 1
}

pub fn compute_caller() -> i32 {
    compute_target(41)
}
