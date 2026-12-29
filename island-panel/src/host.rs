// Handles are scoped to one synchronous entry from GJS. Never cache a handle.
#[repr(transparent)]
#[derive(Clone, Copy)]
pub struct Obj(pub u32);
pub const HOST: Obj = Obj(1);
pub const E: Obj = Obj(2);
pub const NIL: Obj = Obj(0);
#[link(wasm_import_module = "env")]
extern "C" {
    fn string(p: *const u8, len: usize) -> Obj;
    fn number(v: f64) -> Obj;
    fn numeric(o: Obj) -> f64;
    fn truth(o: Obj) -> i32;
    fn same(a: Obj, b: Obj) -> i32;
    fn get(o: Obj, k: Obj) -> Obj;
    fn put(o: Obj, k: Obj, v: Obj);
    fn invoke(o: Obj, k: Obj, args: *const Obj, n: usize) -> Obj;
}
impl From<&str> for Obj {
    fn from(s: &str) -> Obj {
        unsafe { string(s.as_ptr(), s.len()) }
    }
}
impl From<f64> for Obj {
    fn from(v: f64) -> Obj {
        unsafe { number(v) }
    }
}
impl From<i32> for Obj {
    fn from(v: i32) -> Obj {
        Obj::from(v as f64)
    }
}
impl From<bool> for Obj {
    fn from(v: bool) -> Obj {
        Obj(if v { 3 } else { 4 })
    }
}
impl PartialEq for Obj {
    fn eq(&self, b: &Obj) -> bool {
        unsafe { same(*self, *b) != 0 }
    }
}
impl Obj {
    pub fn yes(self) -> bool {
        unsafe { truth(self) != 0 }
    }
    pub fn num(self) -> f64 {
        unsafe { numeric(self) }
    }
    pub fn g(self, k: &str) -> Obj {
        unsafe { get(self, k.into()) }
    }
    pub fn n(self, k: &str) -> f64 {
        self.g(k).num()
    }
    pub fn set(self, k: &str, v: impl Into<Obj>) {
        unsafe { put(self, k.into(), v.into()) }
    }
    pub fn call(self, k: &str, args: &[Obj]) -> Obj {
        unsafe { invoke(self, k.into(), args.as_ptr(), args.len()) }
    }
    pub fn run(self, k: &str) -> Obj {
        self.call(k, &[])
    }
    pub fn style(self, k: &str) {
        call!(HOST, "style", self, k);
    }
    pub fn watch(self, signal: &str, event: &str, index: i32) {
        call!(HOST, "watch", self, signal, event, index);
    }
    pub fn change(self, key: &str, v: impl Into<Obj>) {
        call!(HOST, "change", self, key, v.into());
    }
    pub fn add(self, child: Obj) {
        call!(self, "add_child", child);
    }
    pub fn pos(self) -> (f64, f64) {
        let p = self.run("get_transformed_position");
        (p.n("0"), p.n("1"))
    }
}
