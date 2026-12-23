//! Generational storage. Iteration is always in index order, which keeps every
//! peer visiting entities in the same sequence.

use serde::{Deserialize, Serialize};

/// Entity id: 2 bits kind, 14 bits generation, 16 bits index. Zero is "none".
#[derive(Copy, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Default, Serialize, Deserialize)]
pub struct Eid(pub u32);

#[derive(Copy, Clone, PartialEq, Eq, Debug)]
pub enum EKind {
    None,
    Unit,
    Building,
    Node,
}

impl Eid {
    pub const NONE: Eid = Eid(0);
    #[inline]
    pub fn kind(self) -> EKind {
        match self.0 >> 30 {
            1 => EKind::Unit,
            2 => EKind::Building,
            3 => EKind::Node,
            _ => EKind::None,
        }
    }
    #[inline]
    pub fn idx(self) -> usize {
        (self.0 & 0xFFFF) as usize
    }
    #[inline]
    fn gen(self) -> u16 {
        ((self.0 >> 16) & 0x3FFF) as u16
    }
    #[inline]
    pub fn is_none(self) -> bool {
        self.0 == 0
    }
    #[inline]
    pub fn is_unit(self) -> bool {
        self.kind() == EKind::Unit
    }
    #[inline]
    pub fn is_building(self) -> bool {
        self.kind() == EKind::Building
    }
    #[inline]
    pub fn is_node(self) -> bool {
        self.kind() == EKind::Node
    }
}

impl core::fmt::Debug for Eid {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        write!(f, "{:?}#{}.{}", self.kind(), self.idx(), self.gen())
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Slab<T> {
    tag: u32,
    len: u32,
    items: Vec<Option<T>>,
    gens: Vec<u16>,
    free: Vec<u16>,
}

impl<T> Slab<T> {
    pub fn units() -> Self {
        Self::with_tag(1)
    }
    pub fn buildings() -> Self {
        Self::with_tag(2)
    }
    pub fn nodes() -> Self {
        Self::with_tag(3)
    }
    fn with_tag(tag: u32) -> Self {
        Slab { tag, len: 0, items: Vec::new(), gens: Vec::new(), free: Vec::new() }
    }
    pub fn insert_with(&mut self, f: impl FnOnce(Eid) -> T) -> Eid {
        let i = match self.free.pop() {
            Some(i) => i as usize,
            None => {
                assert!(self.items.len() < 0xFFFF, "entity table full");
                self.items.push(None);
                self.gens.push(0);
                self.items.len() - 1
            }
        };
        let id = Eid(self.tag << 30 | (self.gens[i] as u32) << 16 | i as u32);
        self.items[i] = Some(f(id));
        self.len += 1;
        id
    }
    #[inline]
    fn live(&self, id: Eid) -> bool {
        id.0 >> 30 == self.tag && self.gens.get(id.idx()) == Some(&id.gen())
    }
    #[inline]
    pub fn get(&self, id: Eid) -> Option<&T> {
        if self.live(id) {
            self.items[id.idx()].as_ref()
        } else {
            None
        }
    }
    #[inline]
    pub fn get_mut(&mut self, id: Eid) -> Option<&mut T> {
        if self.live(id) {
            self.items[id.idx()].as_mut()
        } else {
            None
        }
    }
    pub fn contains(&self, id: Eid) -> bool {
        self.get(id).is_some()
    }
    pub fn remove(&mut self, id: Eid) -> Option<T> {
        if !self.live(id) {
            return None;
        }
        let i = id.idx();
        let v = self.items[i].take()?;
        self.gens[i] = (self.gens[i] + 1) & 0x3FFF;
        self.free.push(i as u16);
        self.len -= 1;
        Some(v)
    }
    /// Lift an item out so it can be worked on while the world stays borrowed.
    /// It must be returned with `put_back` in the same step.
    #[inline]
    pub fn lift(&mut self, i: usize) -> Option<T> {
        self.items[i].take()
    }
    #[inline]
    pub fn put_back(&mut self, i: usize, v: T) {
        debug_assert!(self.items[i].is_none());
        self.items[i] = Some(v);
    }
    /// Upper bound of indices, for index loops.
    #[inline]
    pub fn cap(&self) -> usize {
        self.items.len()
    }
    #[inline]
    pub fn at(&self, i: usize) -> Option<&T> {
        self.items[i].as_ref()
    }
    #[inline]
    pub fn at_mut(&mut self, i: usize) -> Option<&mut T> {
        self.items[i].as_mut()
    }
    pub fn len(&self) -> usize {
        self.len as usize
    }
    pub fn is_empty(&self) -> bool {
        self.len == 0
    }
    pub fn iter(&self) -> impl Iterator<Item = &T> {
        self.items.iter().flatten()
    }
    pub fn iter_mut(&mut self) -> impl Iterator<Item = &mut T> {
        self.items.iter_mut().flatten()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stale_ids_do_not_resolve() {
        let mut s: Slab<u32> = Slab::units();
        let a = s.insert_with(|_| 1);
        let b = s.insert_with(|_| 2);
        assert!(a.is_unit());
        assert_eq!(s.remove(a), Some(1));
        let c = s.insert_with(|_| 3);
        assert_eq!(c.idx(), a.idx());
        assert_eq!(s.get(a), None);
        assert_eq!(s.get(c), Some(&3));
        assert_eq!(s.get(b), Some(&2));
        assert_eq!(s.len(), 2);
        assert_eq!(s.get(Eid::NONE), None);
    }
}
