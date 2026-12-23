//! Reader for `.imdl` (layout in docs/ASSETS.md).

use glam::{Quat, Vec3};

pub const VERTEX_SIZE: u64 = 28;

#[derive(Clone, Copy, Debug, Default)]
pub struct Lod {
    pub base_vertex: i32,
    pub first_index: u32,
    pub indices: u32,
}

#[derive(Clone, Debug)]
pub struct Clip {
    pub name: String,
    pub first: u32,
    pub frames: u32,
    pub fps: f32,
    pub looped: bool,
}
impl Clip {
    pub fn seconds(&self) -> f32 {
        self.frames as f32 / self.fps
    }
}

#[derive(Clone, Debug)]
pub struct Point {
    pub name: String,
    pub at: Vec3,
    pub value: f32,
    pub bone: u32,
}

#[derive(Default, Clone)]
pub struct ModelData {
    pub lo: Vec3,
    pub hi: Vec3,
    pub anim_radius: f32,
    pub stride: f32,
    pub skinned: bool,
    pub lods: Vec<Lod>,
    pub bones: u32,
    pub clips: Vec<Clip>,
    pub points: Vec<Point>,
    pub vertices: Vec<u8>,
    pub indices: Vec<u8>,
    pub anim: Vec<u8>,
}

struct Reader<'a> {
    b: &'a [u8],
    at: usize,
}
impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], String> {
        let s = self.b.get(self.at..self.at + n).ok_or("model file ends early")?;
        self.at += n;
        Ok(s)
    }
    fn u32(&mut self) -> Result<u32, String> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }
    fn f32(&mut self) -> Result<f32, String> {
        Ok(f32::from_bits(self.u32()?))
    }
    fn vec3(&mut self) -> Result<Vec3, String> {
        Ok(Vec3::new(self.f32()?, self.f32()?, self.f32()?))
    }
    /// `n` numbers, stored as all their low bytes and then all their high bytes.
    fn plane(&mut self, n: usize) -> Result<impl Iterator<Item = u16> + use<'a>, String> {
        let (lo, hi) = (self.take(n)?, self.take(n)?);
        Ok(lo.iter().zip(hi).map(|(a, b)| u16::from_le_bytes([*a, *b])))
    }
    fn name(&mut self) -> Result<String, String> {
        let s = self.take(16)?;
        let n = s.iter().position(|c| *c == 0).unwrap_or(16);
        Ok(String::from_utf8_lossy(&s[..n]).into_owned())
    }
}

/// Bits kept of each vertex column in a packed model, and whether it has a sign:
/// position, sway weight, normal, tangent, uv. The last four columns are kept whole.
const KEPT: [(u32, bool); 10] =
    [(13, false), (13, false), (13, false), (8, false), (9, true), (9, true), (7, true), (7, true), (13, false), (13, false)];

fn unzigzag(v: u16) -> i16 {
    (v >> 1) as i16 ^ -((v & 1) as i16)
}

impl ModelData {
    /// Version 1 as Blender writes it, or version 2 as `tools/pack.py` does (already inflated).
    pub fn parse(b: &[u8]) -> Result<ModelData, String> {
        let mut r = Reader { b, at: 0 };
        if r.take(4)? != b"IMDL" {
            return Err("not a model".into());
        }
        let version = r.u32()?;
        if !(1..=2).contains(&version) {
            return Err(format!("model version {version}"));
        }
        let skinned = r.u32()? & 1 != 0;
        let (lo, hi) = (r.vec3()?, r.vec3()?);
        let (anim_radius, stride) = (r.f32()?, r.f32()?);
        let (lods, bones, clips, frames, points) = (r.u32()?, r.u32()?, r.u32()?, r.u32()?, r.u32()?);
        let mut table = vec![];
        for _ in 0..lods {
            let (v, i) = (r.u32()?, r.u32()?);
            r.take(8)?;
            table.push((v, i));
        }
        let mut m = ModelData { lo, hi, anim_radius, stride, skinned, bones, ..Default::default() };
        for _ in 0..clips {
            m.clips.push(Clip { name: r.name()?, first: r.u32()?, frames: r.u32()?.max(1), fps: r.f32()?, looped: r.u32()? != 0 });
        }
        for _ in 0..points {
            m.points.push(Point { name: r.name()?, at: r.vec3()?, value: r.f32()?, bone: r.u32()? });
        }
        if version == 2 {
            m.unpack(&mut r, &table, frames as usize)?;
            return Ok(m);
        }
        let mut base = 0;
        for (v, i) in &table {
            m.vertices.extend_from_slice(r.take(*v as usize * VERTEX_SIZE as usize)?);
            m.lods.push(Lod { base_vertex: base, first_index: 0, indices: *i });
            base += *v as i32;
        }
        for (k, (_, i)) in table.iter().enumerate() {
            m.lods[k].first_index = (m.indices.len() / 2) as u32;
            let bytes = *i as usize * 2;
            m.indices.extend_from_slice(r.take(bytes)?);
            if bytes % 4 != 0 {
                r.take(2)?;
                m.indices.extend_from_slice(&[0, 0]);
            }
        }
        m.anim = r.take((frames * bones) as usize * 16)?.to_vec();
        Ok(m)
    }

    fn unpack(&mut self, r: &mut Reader, table: &[(u32, u32)], frames: usize) -> Result<(), String> {
        const SIZE: usize = VERTEX_SIZE as usize;
        let mut base = 0;
        for (v, i) in table {
            let (n, at) = (*v as usize, self.vertices.len());
            self.vertices.resize(at + n * SIZE, 0);
            let out = &mut self.vertices[at..];
            for c in 0..SIZE / 2 {
                let mut q = 0i16;
                for (k, d) in r.plane(n)?.enumerate() {
                    let x = match KEPT.get(c) {
                        None => d,
                        Some((bits, signed)) => {
                            q = q.wrapping_add(unzigzag(d));
                            let top = (1i32 << (bits - *signed as u32)) - 1;
                            let full = if *signed { 32767 } else { 65535 };
                            ((q as i32 * full + (q as i32).signum() * (top / 2)) / top) as u16
                        }
                    };
                    out[k * SIZE + c * 2..][..2].copy_from_slice(&x.to_le_bytes());
                }
            }
            self.lods.push(Lod { base_vertex: base, first_index: 0, indices: *i });
            base += *v as i32;
        }
        for (k, (_, i)) in table.iter().enumerate() {
            self.lods[k].first_index = (self.indices.len() / 2) as u32;
            // Each index counts back from the first vertex not used yet.
            let mut next = 0u16;
            for back in r.plane(*i as usize)? {
                let j = next.wrapping_sub(back);
                next = next.max(j.wrapping_add(1));
                self.indices.extend_from_slice(&j.to_le_bytes());
            }
            if i % 2 != 0 {
                self.indices.extend_from_slice(&[0, 0]);
            }
        }
        let bones = self.bones as usize;
        self.anim = vec![0; frames * bones * 16];
        for c in 0..8 {
            let mut last = 0i16;
            for (k, d) in r.plane(frames * bones)?.enumerate() {
                let (bone, frame) = (k / frames, k % frames);
                last = if frame == 0 { 0 } else { last }.wrapping_add(unzigzag(d));
                self.anim[(frame * bones + bone) * 16 + c * 2..][..2].copy_from_slice(&last.to_le_bytes());
            }
        }
        Ok(())
    }

    pub fn clip(&self, name: &str) -> Option<usize> {
        self.clips.iter().position(|c| c.name == name)
    }

    #[cfg(test)]
    fn turned(&self, bone: u32, frame: u32) -> Quat {
        let at = ((frame * self.bones + bone) * 16) as usize;
        let s = |i: usize| i16::from_le_bytes([self.anim[at + i * 2], self.anim[at + i * 2 + 1]]) as f32 / 32767.0;
        Quat::from_xyzw(s(0), s(1), s(2), s(3)).normalize()
    }

    /// Where a point on a bone is in model space at an exact frame.
    pub fn bone_point(&self, bone: u32, frame: u32, p: Vec3) -> Vec3 {
        let at = ((frame * self.bones + bone) * 16) as usize;
        let Some(b) = self.anim.get(at..at + 16) else { return p };
        let s = |i: usize| i16::from_le_bytes([b[i * 2], b[i * 2 + 1]]) as f32 / 32767.0;
        let q = Quat::from_xyzw(s(0), s(1), s(2), s(3)).normalize();
        let t = Vec3::new(s(4), s(5), s(6)) * self.anim_radius;
        let k = u16::from_le_bytes([b[14], b[15]]) as f32 / 16384.0;
        q * p * k + t
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every model the game downloads, next to the one it was packed from if that is here.
    #[test]
    fn shipped_models_parse() {
        let root = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");
        let Ok(rd) = std::fs::read_dir(format!("{root}/web/assets/models")) else { return };
        for f in rd.flatten() {
            let (path, name) = (f.path(), f.file_name());
            let b = miniz_oxide::inflate::decompress_to_vec_zlib(&std::fs::read(&path).unwrap()).unwrap();
            let m = ModelData::parse(&b).unwrap_or_else(|e| panic!("{name:?}: {e}"));
            let size = m.hi - m.lo;
            assert!(size.min_element() > 0.0 && size.max_element() < 20.0, "{name:?} has odd bounds {size}");
            assert!(!m.lods.is_empty());
            for l in &m.lods {
                let end = (l.first_index + l.indices) as usize * 2;
                let last = m.lods.iter().map(|o| o.base_vertex).filter(|b| *b > l.base_vertex).min();
                let room = last.unwrap_or(m.vertices.len() as i32 / VERTEX_SIZE as i32) - l.base_vertex;
                let ix = m.indices[l.first_index as usize * 2..end].chunks(2).map(|b| u16::from_le_bytes([b[0], b[1]]) as i32);
                assert!(ix.max() < Some(room), "{name:?} has an index out of range");
            }
            // Bones at rest-like frames stay near the model.
            for c in &m.clips {
                let p = m.bone_point(0, c.first, Vec3::ZERO);
                assert!(p.length() < 5.0, "{name:?} {} root at {p}", c.name);
            }
            let Ok(raw) = std::fs::read(format!("{root}/build/models/{}", name.to_string_lossy())) else { continue };
            let raw = ModelData::parse(&raw).unwrap();
            assert_eq!((raw.vertices.len(), raw.indices.len()), (m.vertices.len(), m.indices.len()), "{name:?}");
            assert!(raw.anim == m.anim, "{name:?} moves differently");
            // The corners of the triangles, in order, are the same but for rounding.
            for (a, b) in raw.lods.iter().zip(&m.lods) {
                for k in (0..a.indices as usize).step_by(7) {
                    let corner = |m: &ModelData, l: &Lod| {
                        let i = (l.first_index as usize + k) * 2;
                        let v = l.base_vertex as usize + u16::from_le_bytes([m.indices[i], m.indices[i + 1]]) as usize;
                        m.vertices[v * 28..][..28].chunks(2).map(|b| u16::from_le_bytes([b[0], b[1]])).collect::<Vec<_>>()
                    };
                    let (x, y) = (corner(&raw, a), corner(&m, b));
                    for c in 0..14 {
                        let near = match KEPT.get(c) {
                            None => 0,
                            Some((bits, signed)) => (32768 << !*signed as u32) / ((1 << (bits - *signed as u32)) - 1) / 2 + 2,
                        };
                        let off = if (4..8).contains(&c) { x[c] as i16 as i32 - y[c] as i16 as i32 } else { x[c] as i32 - y[c] as i32 };
                        assert!(off.abs() <= near, "{name:?} column {c}: {} became {}", x[c], y[c]);
                    }
                }
            }
        }
    }

    /// Any clip may break off for another, and poses are blended the short way round. So nothing
    /// may turn by more than half a circle on its way out, or it comes back through the body.
    /// (A foot goes a few degrees too far here and there, which nobody can see.)
    #[test]
    fn clips_can_break_off() {
        let root = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");
        let Ok(rd) = std::fs::read_dir(format!("{root}/web/assets/models")) else { return };
        let mut bad = vec![];
        for f in rd.flatten() {
            let b = miniz_oxide::inflate::decompress_to_vec_zlib(&std::fs::read(f.path()).unwrap()).unwrap();
            let m = ModelData::parse(&b).unwrap();
            let Some(rest) = m.clip("idle").map(|i| m.clips[i].first) else { continue };
            // Nothing follows upon death.
            for c in m.clips.iter().filter(|c| c.name != "death") {
                for bone in 0..m.bones {
                    let home = m.turned(bone, rest);
                    let mut q = m.turned(bone, c.first);
                    if q.dot(home) < 0.0 {
                        q = -q;
                    }
                    let mut least = 1.0f32;
                    for k in 1..c.frames {
                        let n = m.turned(bone, c.first + k);
                        q = if n.dot(q) < 0.0 { -n } else { n };
                        least = least.min(q.dot(home));
                    }
                    let ball = f.file_name() == "roller.imdl" && bone == 1;
                    if least < -0.04 && !ball {
                        bad.push(format!("{:?} {} bone {bone}: {:.0} degrees", f.file_name(), c.name, least.acos().to_degrees() * 2.0));
                    }
                }
            }
        }
        assert!(bad.is_empty(), "{}", bad.join("\n"));
    }
}
