pub struct Engine { name: String }
impl Engine {
    pub fn new() -> Engine { Engine { name: String::from("e") } }
    pub fn run(&self) -> i32 { self.step() }
    fn step(&self) -> i32 { 1 }
}
pub fn run() { let e = Engine::new(); let _ = e.run(); }
