pub fn rust_func(x: i32) -> i32 {
    x + 1
}

pub struct RustStruct {
    pub n: i32,
}

impl RustStruct {
    pub fn rust_method(&self) -> i32 {
        rust_func(self.n)
    }
}
