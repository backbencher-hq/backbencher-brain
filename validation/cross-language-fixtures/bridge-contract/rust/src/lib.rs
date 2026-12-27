use std::process::Command;

#[get("/api/users/{id}")]
pub async fn list_items() {}

pub fn notify() {
    let _ = reqwest::get("http://service/api/users/1");
    Command::new("python3").arg("scripts/tool.py").status();
}

#[no_mangle]
pub extern "C" fn add_numbers(a: i32, b: i32) -> i32 {
    a + b
}
