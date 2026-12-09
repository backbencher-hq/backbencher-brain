pub fn compute_total(items: &[f64]) -> f64 {
    items.iter().sum()
}

pub struct AccountService;

impl AccountService {
    pub fn handle_request(&self, id: &str) -> String {
        format!("account:{}", id)
    }
}

pub const ONLY_RUST: u32 = 1;
