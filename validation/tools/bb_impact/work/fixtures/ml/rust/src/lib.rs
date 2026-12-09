pub fn compute_total(a: i32, b: i32) -> i32 { a + b }
pub fn report(a: i32) -> i32 { compute_total(a, 1) }
pub fn audit(a: i32) -> i32 { compute_total(a, 2) }
mod deeper {
    pub fn nested(a: i32) -> i32 { super::compute_total(a, 3) }
}
pub fn top(a: i32) -> i32 { deeper::nested(a) }
