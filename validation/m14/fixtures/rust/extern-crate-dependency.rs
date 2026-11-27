// `extern crate foo;` DECLARES A CRATE DEPENDENCY with no path — the only spelling that names a
// crate the file does not import through `use` (2015 edition, and still the form that binds a crate
// name for `#[macro_use]`). The analyzer recorded an `ImportInfo` row for it and published NO
// relationship, so the dependency was invisible to every graph reader. MEASURED over the 2,532-file
// population: 22 sites, 0 published (Grace's generated SDK declares serde/serde_json/url this way).
//
// The edge is `imports` and the target is the CRATE — a dependency, not a declaration — with the
// bound name on `items` (an alias renames it: `extern crate core as std_core;` binds `std_core`).
extern crate alloc;
extern crate core as std_core;

pub fn bump(n: usize) -> usize {
    n + 1
}
