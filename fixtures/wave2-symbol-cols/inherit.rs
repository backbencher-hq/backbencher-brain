/// Anything with an area.
pub trait Shape {
    /// Compute the area.
    fn area(&self) -> f64;
}

/// A rectangle.
pub struct Rect { pub w: f64, pub h: f64 }

impl Shape for Rect {
    /// Rectangle area.
    fn area(&self) -> f64 { self.w * self.h }
}

impl Rect {
    /// Build a square.
    pub fn square(s: f64) -> Self { Rect { w: s, h: s } }
}
