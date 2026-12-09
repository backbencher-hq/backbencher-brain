struct Engine { rpm: u32 }
impl Engine {
    fn start(&self) -> u32 { self.rpm }
}
fn used_fn() -> u32 { 1 }
fn dead_fn() -> u32 { 2 }
fn main() {
    let e = Engine { rpm: 10 };
    println!("{} {}", used_fn(), e.start());
}
