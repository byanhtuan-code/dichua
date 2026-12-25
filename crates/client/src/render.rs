//! The frame: shadows, depth prepass, occlusion, lit scene, post.

use crate::gpu::*;
use crate::heights::{Heights, FINE};
use crate::model::{Clip, Lod, ModelData, Point, VERTEX_SIZE};
use crate::scatter::{Scrap, Seat};
use crate::shaders;
use crate::sky;
use bytemuck::{Pod, Zeroable};
use glam::{Mat4, Vec3, Vec4};
use std::cell::OnceCell;
use std::future::Future;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, AtomicU32};
use std::sync::Arc;
use wgpu::*;

pub type ModelId = u16;

/// Mirrors `Inst` in model.wgsl.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct Inst {
    pub pos: Vec3,
    pub scale: f32,
    pub rot: [f32; 4],
    pub anim: [u32; 4],
    pub mixv: [f32; 4],
    pub tint: [f32; 4],
    pub look: [f32; 4],
    pub mask: [u32; 4],
}
impl Default for Inst {
    fn default() -> Self {
        Inst {
            pos: Vec3::ZERO,
            scale: 1.0,
            rot: [0.0, 0.0, 0.0, 1.0],
            anim: [0; 4],
            mixv: [0.0, 0.0, 0.0, 1.0],
            tint: [0.5, 0.5, 0.5, 0.0],
            look: [99.0, 0.0, 1.0, 0.0],
            mask: [0; 4],
        }
    }
}
pub const F_GHOST_OK: u32 = 2;
pub const F_GHOST_BAD: u32 = 4;
/// Multiply the colour by the tint: litter that must not outshine the insects.
pub const F_SHADE: u32 = 8;
const F_SKINNED: u32 = 256;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct Decal {
    pub at: [f32; 4],
    pub color: [f32; 4],
    pub shape: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct Mote {
    pub pos: Vec3,
    pub size: f32,
    pub vel: Vec3,
    pub spin: f32,
    pub color: [f32; 4],
    pub kind: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct Bar {
    pub rect: [f32; 4],
    pub color: [f32; 4],
    pub back: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct Lamp {
    pub pos: [f32; 4],
    pub color: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct FrameData {
    view_proj: Mat4,
    inv_view_proj: Mat4,
    light_vp: Mat4,
    eye: Vec4,
    fwd: Vec4,
    sun: Vec4,
    sun_color: Vec4,
    screen: Vec4,
    map: Vec4,
    wind: Vec4,
    shadow: Vec4,
    opts: Vec4,
    focus: Vec4,
    haze: Vec4,
    sh: [Vec4; 9],
    lights: [Lamp; 12],
    counts: [u32; 4],
}

/// How a bucket of instances is drawn.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Pass {
    /// Buildings, plants, everything that hides units.
    Solid,
    /// Units: marked in the stencil and drawn as a wash when hidden.
    Unit,
    /// With a dissolve height: construction, collapse, fading corpses.
    Cut,
    /// Placement preview.
    Ghost,
}
const PASSES: usize = 4;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Quality {
    pub scale: f32,
    pub shadow: u32,
    pub ssao: bool,
    pub high: bool,
    pub clutter: f32,
    pub dof: bool,
}
impl Quality {
    pub fn preset(i: usize) -> Quality {
        match i {
            0 => Quality { scale: 1.0, shadow: 768, ssao: false, high: false, clutter: 0.20, dof: false },
            1 => Quality { scale: 1.0, shadow: 1024, ssao: false, high: false, clutter: 0.35, dof: false },
            2 => Quality { scale: 1.0, shadow: 1280, ssao: false, high: true, clutter: 0.45, dof: false },
            _ => Quality { scale: 1.0, shadow: 2048, ssao: true, high: true, clutter: 0.85, dof: true },
        }
    }
}

#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
pub struct Model {
    pub name: String,
    pub lo: Vec3,
    pub hi: Vec3,
    /// Bounding sphere about the middle of the bounds.
    pub mid: Vec3,
    pub radius: f32,
    pub stride: f32,
    pub clips: Vec<Clip>,
    pub points: Vec<Point>,
    pub bones: u32,
    pub anim_base: u32,
    lods: Vec<Lod>,
    /// Radius in pixels from which the finest level pays off.
    fine: f32,
    vbuf: Buffer,
    ibuf: Buffer,
    info: Buffer,
    tex: [TextureView; 2],
    bind: BindGroup,
    pub data: ModelData,
}
impl Model {
    pub fn clip(&self, name: &str) -> Option<usize> {
        self.clips.iter().position(|c| c.name == name)
    }
    pub fn point(&self, name: &str) -> Option<&Point> {
        self.points.iter().find(|p| p.name == name)
    }
}

struct ScenePipes {
    ground: RenderPipeline,
    model: RenderPipeline,
    cut: RenderPipeline,
    xray: RenderPipeline,
    ghost: RenderPipeline,
    water: RenderPipeline,
    mark: RenderPipeline,
    wide: RenderPipeline,
    leaf: RenderPipeline,
    mote: RenderPipeline,
    rain: RenderPipeline,
    splash: RenderPipeline,
}

struct Pipes {
    shadow_model: RenderPipeline,
    shadow_cut: RenderPipeline,
    shadow_ground: RenderPipeline,
    pre_model: RenderPipeline,
    pre_cut: RenderPipeline,
    pre_ground: RenderPipeline,
    ssao: RenderPipeline,
    blur: RenderPipeline,
    scene_1x: ScenePipes,
    scene_ms: ScenePipes,
    bright: RenderPipeline,
    down: RenderPipeline,
    up: RenderPipeline,
    last: RenderPipeline,
    bar: RenderPipeline,
}

#[derive(Clone)]
struct Layouts {
    geo: BindGroupLayout,
    lit: BindGroupLayout,
    lite: BindGroupLayout,
    model: BindGroupLayout,
    ground: BindGroupLayout,
    decal: BindGroupLayout,
    mote: BindGroupLayout,
    ssao: BindGroupLayout,
    post: BindGroupLayout,
    bar: BindGroupLayout,
}

#[derive(Clone, Copy, PartialEq)]
enum Litter {
    Shadow,
    Depth,
    Lit,
}

/// Screen-sized targets.
struct Targets {
    size: (u32, u32),
    color: Option<TextureView>,
    depth: TextureView,
    depth_only: TextureView,
    resolved: TextureView,
    ao_a: TextureView,
    ao_b: TextureView,
    bloom: Vec<(TextureView, (u32, u32))>,
    ssao_a: BindGroup,
    ssao_b: BindGroup,
    bright_bg: BindGroup,
    down_bgs: Vec<BindGroup>,
    up_bgs: Vec<BindGroup>,
    final_bg: BindGroup,
}

/// A storage buffer that grows when needed.
struct Pool {
    label: &'static str,
    buf: Buffer,
    cap: u64,
}
impl Pool {
    fn new(g: &Gpu, label: &'static str, cap: u64) -> Pool {
        Pool { label, buf: g.buffer(label, cap, BufferUsages::STORAGE), cap }
    }
    /// Returns true when the buffer was replaced and bindings must follow.
    fn put(&mut self, g: &Gpu, data: &[u8]) -> bool {
        let need = data.len() as u64;
        let grown = need > self.cap;
        if grown {
            self.cap = need.next_power_of_two();
            self.buf = g.buffer(self.label, self.cap, BufferUsages::STORAGE);
        }
        g.write(&self.buf, 0, data);
        grown
    }
}

#[derive(Clone, Copy)]
struct Draw {
    model: ModelId,
    lod: u8,
    first: u32,
    count: u32,
}

/// Everything one frame wants drawn.
#[derive(Default)]
pub struct Lists {
    buckets: Vec<Vec<Inst>>,
    pub marks: Vec<Decal>,
    pub wides: Vec<Decal>,
    pub leaves: Vec<Decal>,
    pub motes: Vec<Mote>,
    pub bars: Vec<Bar>,
    pub lamps: Vec<Lamp>,
    /// Leave out what only helps to play: hidden units shining through the grass.
    pub plain: bool,
}
impl Lists {
    pub fn clear(&mut self) {
        self.buckets.iter_mut().for_each(Vec::clear);
        self.marks.clear();
        self.wides.clear();
        self.leaves.clear();
        self.motes.clear();
        self.bars.clear();
        self.lamps.clear();
    }
    fn push(&mut self, pass: Pass, model: ModelId, lod: usize, i: Inst) {
        let k = (model as usize * 3 + lod) * PASSES + pass as usize;
        if self.buckets.len() <= k {
            self.buckets.resize_with(k + 1, Vec::new);
        }
        self.buckets[k].push(i);
    }
}

pub struct View {
    pub view_proj: Mat4,
    pub eye: Vec3,
    pub fwd: Vec3,
    pub near: f32,
    /// Height of the image plane at distance 1 is 1 / proj_scale.
    pub proj_scale: f32,
    pub focus: f32,
    pub planes: [Vec4; 5],
    /// Where the corners of the screen meet the lowest ground.
    pub corners: [glam::Vec2; 4],
    /// Cast shadows in this circle rather than between the corners.
    pub lit: Option<(Vec3, f32)>,
}
impl View {
    pub fn sees(&self, c: Vec3, r: f32) -> bool {
        self.planes.iter().all(|p| p.x * c.x + p.y * c.y + p.z * c.z + p.w > -r)
    }
}

/// Scattered litter, fixed for the whole match.
struct Clutter {
    buf: Buffer,
    geo: BindGroup,
    lit: BindGroup,
    /// Per chunk, runs of (model, first, count).
    runs: Vec<Vec<(ModelId, u32, u32)>>,
    at_tile: Vec<Vec<u32>>,
    /// What the buffer holds; covered scraps have a scale of nothing.
    insts: Vec<Inst>,
    scales: Vec<f32>,
    seats: Vec<Seat>,
}

pub struct Land {
    pub heights: Heights,
    w: u32,
    h: u32,
    height_tex: Texture,
    fow_tex: Texture,
    /// Which 8x8 chunks hold water.
    wet: Vec<bool>,
}

/// How far the ground can be seen beyond the map; `EDGE` in terrain.wgsl.
const RIM: i32 = 12;
pub const CHUNK: i32 = 8;

/// What a model wears until its own colours arrive: leaf, wood, stone, amber or earth.
fn stand_in(model: &str) -> [u8; 4] {
    let is = |list: &[&str]| list.iter().any(|p| model.starts_with(p));
    if is(&["stalk", "blossom", "c_sprout", "c_clover", "c_blade", "c_moss", "c_duckweed", "c_reed"]) {
        [82, 112, 44, 0]
    } else if is(&["c_needle", "c_twig", "c_bark", "c_leafbit", "scaffold"]) {
        [88, 62, 40, 0]
    } else if is(&["pebble", "c_pebble", "grit"]) {
        [122, 118, 110, 0]
    } else if is(&["resin", "amber"]) {
        [196, 112, 24, 0]
    } else {
        [104, 86, 62, 0]
    }
}

fn chunks_in(n: i32) -> i32 {
    (n + CHUNK - 1) / CHUNK
}

pub struct Renderer {
    /// Milliseconds the graphics card takes over a frame (as bits), and whether one is being timed.
    pub load: Arc<(AtomicU32, AtomicBool)>,
    pub gpu: Gpu,
    pub quality: Quality,
    pub mood: sky::Mood,
    lay: Layouts,
    /// Empty until the browser has compiled the shaders.
    pipes: Rc<OnceCell<Pipes>>,
    smp: Sampler,
    smp_rep: Sampler,
    smp_cmp: Sampler,
    frame: Buffer,
    insts: Pool,
    bones: Pool,
    bone_data: Vec<u8>,
    bones_dirty: bool,
    chunk_buf: Pool,
    mark_buf: Pool,
    wide_buf: Pool,
    leaf_buf: Pool,
    mote_buf: Pool,
    bar_buf: Pool,
    env: TextureView,
    dapple: TextureView,
    sh: [Vec4; 9],
    shadow: TextureView,
    white: TextureView,
    black: TextureView,
    flat_n: TextureView,
    blank_arr: TextureView,
    dummy_depth_ms: TextureView,
    ground_c: Option<Texture>,
    ground_n: Option<Texture>,
    ground_id: Texture,
    leaf_c: Option<Texture>,
    leaf_n: Option<Texture>,
    grids: Vec<(u32, Buffer, u32)>,
    targets: Targets,
    canvas: (u32, u32),
    geo: BindGroup,
    lit: BindGroup,
    lite: BindGroup,
    ground_bg: BindGroup,
    mote_bg: BindGroup,
    bar_bg: BindGroup,
    decal_bgs: [BindGroup; 3],
    pub land: Option<Land>,
    clutter: Option<Clutter>,
    pub models: Vec<Model>,
    pub stats: Stats,
    /// Triangles drawn per model in the last frame.
    tally: std::cell::RefCell<Vec<u32>>,
    frame_no: u32,
    flat_scratch: Vec<Inst>,
    chunks_scratch: Vec<[f32; 4]>,
    waters_scratch: Vec<[f32; 4]>,
    seen_scratch: Vec<usize>,
    /// Takes the place of the screen while a film is made.
    #[cfg(feature = "film")]
    pub film: Option<crate::film::Reel>,
}

#[derive(Default, Clone, Copy, Debug)]
pub struct Stats {
    pub draws: u32,
    pub tris: u32,
    pub insts: u32,
}

const V: ShaderStages = ShaderStages::VERTEX;
const F: ShaderStages = ShaderStages::FRAGMENT;
const VF: ShaderStages = ShaderStages::VERTEX_FRAGMENT;

impl Renderer {
    /// The renderer, and what is still to be done: compiling the shaders.
    /// Until then it takes in models and textures, but draws nothing.
    pub fn new(gpu: Gpu, canvas: (u32, u32), quality: Quality, mood_ix: usize) -> (Renderer, impl Future<Output = ()> + use<>) {
        use TextureSampleType as T;
        use TextureViewDimension as D;
        let d = &gpu.device;
        let layout = |label, entries: &[BindGroupLayoutEntry]| d.create_bind_group_layout(&BindGroupLayoutDescriptor { label: Some(label), entries });
        let unfilt = T::Float { filterable: false };
        let lay = Layouts {
            geo: layout("geo", &[
                uniform(0, VF),
                sampler(2, VF, SamplerBindingType::Filtering),
                tex_of(7, VF, D::D2, unfilt, false),
                storage(10, VF),
                storage(11, V),
            ]),
            lit: layout("lit", &[
                uniform(0, VF),
                sampler(1, VF, SamplerBindingType::Filtering),
                sampler(2, VF, SamplerBindingType::Filtering),
                sampler(3, F, SamplerBindingType::Comparison),
                tex_of(4, F, D::D2, T::Depth, false),
                tex(5, F, D::D2, true),
                tex(6, F, D::D2, true),
                tex_of(7, VF, D::D2, unfilt, false),
                tex(8, F, D::D2, true),
                tex(9, F, D::D2, true),
                storage(10, VF),
                storage(11, V),
            ]),
            lite: layout("lite", &[uniform(0, VF)]),
            model: layout("model", &[uniform(0, VF), tex(1, F, D::D2, true), tex(2, F, D::D2, true)]),
            ground: layout("ground", &[
                tex(0, VF, D::D2Array, true),
                tex(1, F, D::D2Array, true),
                tex_of(2, VF, D::D2, T::Uint, false),
                storage(3, V),
            ]),
            decal: layout("decal", &[storage(0, VF), tex(1, F, D::D2Array, true), tex(2, F, D::D2Array, true)]),
            mote: layout("mote", &[storage(0, VF)]),
            ssao: layout("ssao", &[tex_of(0, F, D::D2, T::Depth, true), tex(1, F, D::D2, false)]),
            post: layout("post", &[
                tex(0, F, D::D2, true),
                sampler(1, F, SamplerBindingType::Filtering),
                tex(2, F, D::D2, true),
                tex_of(3, F, D::D2, T::Depth, true),
            ]),
            bar: layout("bar", &[storage(0, VF)]),
        };
        let pipes = Rc::new(OnceCell::new());
        let shaders = {
            let (device, format, mods, lay, pipes) = (d.clone(), gpu.format, Modules::new(&gpu), lay.clone(), pipes.clone());
            async move {
                let done = side_by_side(&device, || build_pipes(&device, format, &lay, &mods)).await;
                let _ = pipes.set(done);
            }
        };
        let smp = |addr, aniso, compare| {
            d.create_sampler(&SamplerDescriptor {
                address_mode_u: addr,
                address_mode_v: addr,
                mag_filter: FilterMode::Linear,
                min_filter: FilterMode::Linear,
                mipmap_filter: MipmapFilterMode::Linear,
                anisotropy_clamp: aniso,
                compare,
                ..Default::default()
            })
        };
        let one = |fmt, px: [u8; 4], layers: u32| {
            let t = gpu.texture("flat", &Tex { layers, ..Tex::data(1, 1, 1, fmt) });
            for l in 0..layers {
                gpu.write_texture(&t, 0, l, (1, 1), 4, &px);
            }
            t
        };
        let white = view(&one(TextureFormat::Rgba8Unorm, [255; 4], 1));
        let black = view(&one(TextureFormat::Rgba8Unorm, [0, 0, 0, 255], 1));
        let flat_n = view(&one(TextureFormat::Rgba8Unorm, [128, 128, 150, 255], 1));
        let mood = sky::mood(mood_ix);
        let (env, sh) = make_env(&gpu, &mood);
        let dt = gpu.texture("dapple", &Tex::data(512, 512, 1, TextureFormat::R8Unorm));
        gpu.write_texture(&dt, 0, 0, (512, 512), 1, &sky::dapple(512));
        let ground_id = gpu.texture("ground id", &Tex::data(1, 1, 1, TextureFormat::R8Uint));
        let (smp_a, smp_b) = (smp(AddressMode::ClampToEdge, 1, None), smp(AddressMode::Repeat, 4, None));
        let smp_c = smp(AddressMode::ClampToEdge, 1, Some(CompareFunction::LessEqual));
        let dummy_depth_tex = gpu.texture("depth dummy", &Tex::target(1, 1, SAMPLES, DEPTH));
        let dummy_depth_ms = dummy_depth_tex.create_view(&TextureViewDescriptor { aspect: TextureAspect::DepthOnly, ..Default::default() });
        let targets = make_targets(&gpu, canvas, &quality, &lay, &smp_a, &white, &black, &dummy_depth_ms);
        let shadow = make_shadow(&gpu, &quality);
        let grids = [64u32, 32, 16].iter().map(|n| (*n, grid(&gpu, *n), n * n * 6)).collect();
        let pool = |l, c| Pool::new(&gpu, l, c);
        let insts = pool("instances", 1 << 20);
        let bones = pool("bones", 1 << 16);
        let chunk_buf = pool("chunks", 1 << 14);
        let (mark_buf, wide_buf, leaf_buf) = (pool("marks", 1 << 14), pool("wides", 1 << 12), pool("leaves", 1 << 14));
        let (mote_buf, bar_buf) = (pool("motes", 1 << 18), pool("bars", 1 << 15));
        let mote_bg = gpu.group(&lay.mote, &[(0, mote_buf.buf.as_entire_binding())]);
        let bar_bg = gpu.group(&lay.bar, &[(0, bar_buf.buf.as_entire_binding())]);
        let frame = gpu.buffer("frame", std::mem::size_of::<FrameData>() as u64, BufferUsages::UNIFORM);
        let lite = gpu.group(&lay.lite, &[(0, frame.as_entire_binding())]);
        let empty_h = gpu.texture("no heights", &Tex::data(2, 2, 1, TextureFormat::R32Float));
        let dapple = view(&dt);
        let (geo, lit) = scene_groups(&gpu, &lay, &SceneRes {
            frame: &frame,
            smp: &smp_a,
            rep: &smp_b,
            cmp: &smp_c,
            shadow: &shadow,
            env: &env,
            fow: &white,
            height: &view(&empty_h),
            dapple: &dapple,
            ao: &targets.ao_b,
            insts: &insts.buf,
            bones: &bones.buf,
        });
        let arr = |t: &Texture| t.create_view(&TextureViewDescriptor { dimension: Some(D::D2Array), ..Default::default() });
        let blank = one(TextureFormat::Rgba8Unorm, [90, 70, 50, 128], 2);
        let blank_arr = arr(&blank);
        let ground_bg = gpu.group(&lay.ground, &[
            (0, BindingResource::TextureView(&blank_arr)),
            (1, BindingResource::TextureView(&blank_arr)),
            (2, BindingResource::TextureView(&view(&ground_id))),
            (3, chunk_buf.buf.as_entire_binding()),
        ]);
        let mk_decal = |b: &Pool| gpu.group(&lay.decal, &[
            (0, b.buf.as_entire_binding()),
            (1, BindingResource::TextureView(&blank_arr)),
            (2, BindingResource::TextureView(&blank_arr)),
        ]);
        let decal_bgs = [mk_decal(&leaf_buf), mk_decal(&mark_buf), mk_decal(&wide_buf)];
        let r = Renderer {
            load: Arc::default(),
            quality,
            mood,
            lay,
            pipes,
            smp: smp_a,
            smp_rep: smp_b,
            smp_cmp: smp_c,
            frame,
            insts,
            bones,
            bone_data: vec![0; 16],
            bones_dirty: false,
            chunk_buf,
            mark_buf,
            wide_buf,
            leaf_buf,
            mote_buf,
            bar_buf,
            env,
            dapple,
            sh,
            shadow,
            white,
            black,
            flat_n,
            blank_arr,
            dummy_depth_ms,
            ground_c: None,
            ground_n: None,
            ground_id,
            leaf_c: None,
            leaf_n: None,
            grids,
            targets,
            canvas,
            geo,
            lit,
            lite,
            ground_bg,
            mote_bg,
            bar_bg,
            decal_bgs,
            land: None,
            clutter: None,
            models: vec![],
            stats: Stats::default(),
            tally: Default::default(),
            frame_no: 0,
            flat_scratch: Vec::with_capacity(2048),
            chunks_scratch: Vec::with_capacity(256),
            waters_scratch: Vec::with_capacity(64),
            seen_scratch: Vec::with_capacity(256),
            #[cfg(feature = "film")]
            film: None,
            gpu,
        };
        (r, shaders)
    }

    // ------------------------------------------------------------ resources

    pub fn resize(&mut self, canvas: (u32, u32)) {
        if canvas != self.canvas && canvas.0 > 0 && canvas.1 > 0 {
            self.canvas = canvas;
            self.gpu.resize(canvas);
            self.targets = make_targets(&self.gpu, canvas, &self.quality, &self.lay, &self.smp, &self.white, &self.black, &self.dummy_depth_ms);
            self.rebind();
        }
    }

    pub fn set_quality(&mut self, q: Quality) {
        if q == self.quality {
            return;
        }
        let old = std::mem::replace(&mut self.quality, q);
        if old.shadow != q.shadow {
            self.shadow = make_shadow(&self.gpu, &q);
        }
        self.targets = make_targets(&self.gpu, self.canvas, &q, &self.lay, &self.smp, &self.white, &self.black, &self.dummy_depth_ms);
        self.rebind();
    }

    pub fn set_mood(&mut self, i: usize) {
        self.set_moods(sky::mood(i));
    }
    pub fn set_moods(&mut self, m: sky::Mood) {
        self.mood = m;
        (self.env, self.sh) = make_env(&self.gpu, &self.mood);
        self.rebind();
    }

    fn rebind(&mut self) {
        let hv = self.land.as_ref().map(|l| view(&l.height_tex));
        let fv = self.land.as_ref().map(|l| view(&l.fow_tex));
        let none = hv.is_none().then(|| view(&self.gpu.texture("no heights", &Tex::data(2, 2, 1, TextureFormat::R32Float))));
        let res = |insts| SceneRes {
            frame: &self.frame,
            smp: &self.smp,
            rep: &self.smp_rep,
            cmp: &self.smp_cmp,
            shadow: &self.shadow,
            env: &self.env,
            fow: fv.as_ref().unwrap_or(&self.white),
            height: hv.as_ref().or(none.as_ref()).unwrap(),
            dapple: &self.dapple,
            ao: &self.targets.ao_b,
            insts,
            bones: &self.bones.buf,
        };
        let (geo, lit) = scene_groups(&self.gpu, &self.lay, &res(&self.insts.buf));
        let extra = self.clutter.as_ref().map(|c| scene_groups(&self.gpu, &self.lay, &res(&c.buf)));
        self.geo = geo;
        self.lit = lit;
        if let (Some(c), Some((a, b))) = (self.clutter.as_mut(), extra) {
            c.geo = a;
            c.lit = b;
        }
    }

    #[cfg(target_arch = "wasm32")]
    fn time_frame(&self) {
        use std::sync::atomic::Ordering::Relaxed;
        let clock = || web_sys::window().and_then(|w| w.performance()).map_or(0.0, |p| p.now());
        if self.load.1.swap(true, Relaxed) {
            return;
        }
        let (load, from) = (self.load.clone(), clock());
        self.gpu.queue.on_submitted_work_done(move || {
            let ms = (clock() - from) as f32;
            let old = f32::from_bits(load.0.load(Relaxed));
            load.0.store(if old == 0.0 { ms } else { old + (ms - old) * 0.1 }.to_bits(), Relaxed);
            load.1.store(false, Relaxed);
        });
    }

    pub fn add_model(&mut self, name: &str, bytes: &[u8]) -> Result<ModelId, String> {
        let mut data = ModelData::parse(bytes)?;
        let g = &self.gpu;
        let vbuf = g.buffer_with(name, &data.vertices, BufferUsages::VERTEX);
        let ibuf = g.buffer_with(name, &data.indices, BufferUsages::INDEX);
        let size = data.hi - data.lo;
        let info: [f32; 8] = [data.lo.x, data.lo.y, data.lo.z, 0.0, size.x, size.y, size.z, data.anim_radius];
        let info = g.buffer_with("model info", bytemuck::bytes_of(&info), BufferUsages::UNIFORM);
        let anim_base = (self.bone_data.len() / 16) as u32;
        self.bone_data.extend_from_slice(&data.anim);
        self.bones_dirty = true;
        let plain = g.texture("stand-in", &Tex::data(1, 1, 1, TextureFormat::Rgba8UnormSrgb));
        g.write_texture(&plain, 0, 0, (1, 1), 4, &stand_in(name));
        let tex = [view(&plain), self.flat_n.clone()];
        let bind = model_group(g, &self.lay, &info, &tex);
        data.vertices = vec![];
        data.indices = vec![];
        let m = Model {
            name: name.to_string(),
            lo: data.lo,
            hi: data.hi,
            mid: (data.lo + data.hi) * 0.5,
            radius: size.length() * 0.5,
            stride: data.stride.max(0.05),
            clips: data.clips.clone(),
            points: data.points.clone(),
            bones: data.bones,
            anim_base,
            // Triangles smaller than two pixels are wasted on what stands still.
            fine: if data.bones > 0 { 62.0 } else { (data.lods[0].indices as f32 / 3.0 * 2.0 / std::f32::consts::PI).sqrt().max(62.0) },
            lods: data.lods.clone(),
            vbuf,
            ibuf,
            info,
            tex,
            bind,
            data,
        };
        if let Some(i) = self.models.iter().position(|o| o.name == name) {
            self.models[i] = m;
            return Ok(i as ModelId);
        }
        self.models.push(m);
        Ok(self.models.len() as ModelId - 1)
    }

    /// `part` 0 = colour, 1 = normal, roughness, occlusion.
    #[cfg(target_arch = "wasm32")]
    pub fn set_model_texture(&mut self, model: ModelId, part: usize, bmp: &web_sys::ImageBitmap) {
        let f = if part == 0 { TextureFormat::Rgba8UnormSrgb } else { TextureFormat::Rgba8Unorm };
        let t = self.gpu.texture("model", &Tex::image(bmp.width(), 1, f));
        self.gpu.copy_bitmap(bmp, &t, 0);
        let m = &mut self.models[model as usize];
        m.tex[part] = view(&t);
        m.bind = model_group(&self.gpu, &self.lay, &m.info, &m.tex);
    }

    /// One layer of the ground (`leaf` false) or fallen-leaf arrays.
    #[cfg(target_arch = "wasm32")]
    pub fn set_layer(&mut self, leaf: bool, layer: u32, layers: u32, part: usize, bmp: &web_sys::ImageBitmap) {
        let f = if part == 0 { TextureFormat::Rgba8UnormSrgb } else { TextureFormat::Rgba8Unorm };
        let slot = match (leaf, part) {
            (false, 0) => &mut self.ground_c,
            (false, _) => &mut self.ground_n,
            (true, 0) => &mut self.leaf_c,
            (true, _) => &mut self.leaf_n,
        };
        if slot.as_ref().is_none_or(|t| t.width() != bmp.width()) {
            *slot = Some(self.gpu.texture("layers", &Tex::image(bmp.width(), layers, f)));
        }
        self.gpu.copy_bitmap(bmp, slot.as_ref().unwrap(), layer);
        if leaf { self.bind_decals(); } else { self.bind_ground(); }
    }

    fn bind_decals(&mut self) {
        let arr = |t: &Texture| t.create_view(&TextureViewDescriptor { dimension: Some(TextureViewDimension::D2Array), ..Default::default() });
        let cv = self.leaf_c.as_ref().map(arr);
        let nv = self.leaf_n.as_ref().map(arr);
        let c = cv.as_ref().unwrap_or(&self.blank_arr);
        let n = nv.as_ref().unwrap_or(&self.blank_arr);
        let mk = |b: &Pool| {
            self.gpu.group(&self.lay.decal, &[
                (0, b.buf.as_entire_binding()),
                (1, BindingResource::TextureView(c)),
                (2, BindingResource::TextureView(n)),
            ])
        };
        self.decal_bgs = [mk(&self.leaf_buf), mk(&self.mark_buf), mk(&self.wide_buf)];
    }

    fn bind_ground(&mut self) {
        let (Some(c), Some(n)) = (&self.ground_c, &self.ground_n) else { return };
        let arr = |t: &Texture| t.create_view(&TextureViewDescriptor { dimension: Some(TextureViewDimension::D2Array), ..Default::default() });
        self.ground_bg = self.gpu.group(&self.lay.ground, &[
            (0, BindingResource::TextureView(&arr(c))),
            (1, BindingResource::TextureView(&arr(n))),
            (2, BindingResource::TextureView(&view(&self.ground_id))),
            (3, self.chunk_buf.buf.as_entire_binding()),
        ]);
    }

    /// Take over a new map.
    pub fn set_land(&mut self, map: &instar_sim::map::Map) {
        let (w, h) = (map.w as u32, map.h as u32);
        let heights = Heights::new(map);
        let g = &self.gpu;
        let ht = g.texture("heights", &Tex::data(heights.sw as u32, heights.sh as u32, 1, TextureFormat::R32Float));
        g.write_texture(&ht, 0, 0, (heights.sw as u32, heights.sh as u32), 4, bytemuck::cast_slice(&heights.v));
        self.ground_id = g.texture("ground id", &Tex::data(w, h, 1, TextureFormat::R8Uint));
        let ids: Vec<u8> = map.ground.iter().map(|g| *g as u8).collect();
        g.write_texture(&self.ground_id, 0, 0, (w, h), 1, &ids);
        let fow = g.texture("sight", &Tex::data(w, h, 1, TextureFormat::Rgba8Unorm));
        let level = instar_sim::map::WATER_LEVEL as f32 / 16.0;
        let (cw, ch) = (chunks_in(map.w), chunks_in(map.h));
        let mut wet = vec![false; (cw * ch) as usize];
        for (i, v) in heights.v.iter().enumerate() {
            if *v < level + 0.05 {
                let (x, y) = ((i % heights.sw) / FINE, (i / heights.sw) / FINE);
                let c = (y as i32).min(map.h - 1) / CHUNK * cw + (x as i32).min(map.w - 1) / CHUNK;
                wet[c as usize] = true;
            }
        }
        self.land = Some(Land { heights, w, h, height_tex: ht, fow_tex: fow, wet });
        self.clutter = None;
        self.rebind();
        self.bind_ground();
    }

    pub fn update_heights(&mut self, map: &instar_sim::map::Map, x: i32, y: i32, w: i32, h: i32) {
        let Some(l) = self.land.as_mut() else { return };
        l.heights.refresh(map, x, y, w, h);
        let s = (l.heights.sw as u32, l.heights.sh as u32);
        self.gpu.write_texture(&l.height_tex, 0, 0, s, 4, bytemuck::cast_slice(&l.heights.v));

        // Litter goes along with the ground it lies on.
        let Some(c) = self.clutter.as_mut() else { return };
        let mut moved = vec![];
        for ty in (y - 2).max(0)..(y + h + 2).min(map.h) {
            for tx in (x - 2).max(0)..(x + w + 2).min(map.w) {
                moved.extend_from_slice(&c.at_tile[map.at(tx, ty)]);
            }
        }
        moved.sort_unstable();
        for i in &moved {
            c.seats[*i as usize].settle(&mut c.insts[*i as usize], &l.heights);
        }
        // Neighbours in the buffer travel together, a few still ones among them.
        for run in moved.chunk_by(|a, b| b - a < 48) {
            let (a, b) = (run[0] as usize, run[run.len() - 1] as usize);
            self.gpu.write(&c.buf, (a * std::mem::size_of::<Inst>()) as u64, bytemuck::cast_slice(&c.insts[a..=b]));
        }
    }

    /// RGBA per tile: visible, explored, trail, spare.
    pub fn update_sight(&self, px: &[u8]) {
        if let Some(l) = &self.land {
            self.gpu.write_texture(&l.fow_tex, 0, 0, (l.w, l.h), 4, px);
        }
    }

    /// Hand over the scattered litter.
    pub fn set_clutter(&mut self, mut all: Vec<Scrap>) {
        let Some(l) = &self.land else { return };
        let (w, h) = (l.w as i32, l.h as i32);
        let cw = chunks_in(w);
        let chunk = |t: u32| (t as i32 / w / CHUNK * cw + t as i32 % w / CHUNK) as usize;
        all.sort_by_key(|s| (chunk(s.tile), s.model));
        let mut runs = vec![vec![]; (cw * chunks_in(h)) as usize];
        let mut at_tile = vec![vec![]; (w * h) as usize];
        for (i, s) in all.iter().enumerate() {
            let r: &mut Vec<(ModelId, u32, u32)> = &mut runs[chunk(s.tile)];
            match r.last_mut() {
                Some(x) if x.0 == s.model => x.2 += 1,
                _ => r.push((s.model, i as u32, 1)),
            }
            at_tile[s.tile as usize].push(i as u32);
        }
        let insts: Vec<Inst> = all.iter().map(|s| s.inst).collect();
        let buf = self.gpu.buffer_with("clutter", bytemuck::cast_slice(&insts), BufferUsages::STORAGE);
        self.clutter = Some(Clutter {
            buf,
            geo: self.geo.clone(),
            lit: self.lit.clone(),
            runs,
            at_tile,
            scales: insts.iter().map(|i| i.scale).collect(),
            seats: all.iter().map(|s| s.seat).collect(),
            insts,
        });
        self.rebind();
    }

    /// Remove or restore the litter of one tile.
    pub fn show_clutter(&mut self, tile: usize, on: bool) {
        let Some(c) = &mut self.clutter else { return };
        for i in c.at_tile.get(tile).into_iter().flatten() {
            let k = *i as usize;
            c.insts[k].scale = if on { c.scales[k] } else { 0.0 };
            self.gpu.write(&c.buf, (k * std::mem::size_of::<Inst>()) as u64 + 12, bytemuck::bytes_of(&c.insts[k].scale));
        }
    }

    // ------------------------------------------------------------ drawing

    /// Queue one instance if it can be seen (or throw a shadow into view).
    pub fn draw(&self, lists: &mut Lists, v: &View, pass: Pass, model: ModelId, mut i: Inst) -> bool {
        let m = &self.models[model as usize];
        let c = i.pos + Vec3::Y * m.mid.y * i.scale;
        let r = m.radius * i.scale;
        if !v.sees(c, r + m.hi.y * i.scale * 0.8) {
            return false;
        }
        let px = r * v.proj_scale * self.targets.size.1 as f32 / (c - v.eye).length();
        let k = if self.filming() { 0.3 } else if self.quality.high { 1.0 } else if self.quality.clutter <= 0.3 { 1.8 } else { 1.4 };
        let lod = if px > m.fine * k { 0 } else if px > 17.0 * k { 1 } else { 2 }.min(m.lods.len() - 1);
        if m.bones > 0 {
            i.mask[1] |= F_SKINNED;
            for a in &mut i.anim {
                *a = *a * m.bones + m.anim_base;
            }
        }
        lists.push(pass, model, lod, i);
        true
    }

    /// Size of the picture before it is scaled to the canvas.
    pub fn pixels(&self) -> glam::Vec2 {
        glam::Vec2::new(self.targets.size.0 as f32, self.targets.size.1 as f32)
    }
    pub fn canvas(&self) -> (u32, u32) {
        self.canvas
    }

    #[cfg(feature = "film")]
    fn filming(&self) -> bool {
        self.film.is_some()
    }
    #[cfg(not(feature = "film"))]
    fn filming(&self) -> bool {
        false
    }

    fn light_matrix(&self, v: &View) -> (Mat4, f32, f32) {
        // Fit the sun's view to the patch of ground on screen.
        let sun = self.mood.sun_dir;
        let up = if sun.y.abs() > 0.99 { Vec3::X } else { Vec3::Y };
        let look = Mat4::look_to_rh(Vec3::ZERO, -sun, up);
        if let Some((at, r)) = v.lit {
            let p = look.transform_point3(at);
            let (near, far) = (-p.z - r - 10.0, -p.z + r);
            let proj = Mat4::orthographic_rh(p.x - r, p.x + r, p.y - r, p.y + r, near, far);
            return (proj * look, 2.0 * r / self.quality.shadow as f32, far - near);
        }
        let (mut lo, mut hi) = (Vec3::splat(1e9), Vec3::splat(-1e9));
        for c in v.corners {
            for y in [0.0, 6.5] {
                // Higher ground is met sooner, nearer to the eye.
                let k = y / v.eye.y.max(y + 1.0);
                let p = Vec3::new(c.x, 0.0, c.y).lerp(v.eye, k);
                let p = look.transform_point3(p);
                lo = lo.min(p);
                hi = hi.max(p);
            }
        }
        // Square, stepped size and snapped centre keep the edges from crawling.
        let size = ((hi.x - lo.x).max(hi.y - lo.y) / 2.0).ceil() * 2.0;
        let texel = size / self.quality.shadow as f32;
        let cx = ((lo.x + hi.x) * 0.5 / texel).round() * texel;
        let cy = ((lo.y + hi.y) * 0.5 / texel).round() * texel;
        let (near, far) = (-hi.z - 14.0, -lo.z + 1.0);
        let half = size * 0.5;
        let proj = Mat4::orthographic_rh(cx - half, cx + half, cy - half, cy + half, near, far);
        (proj * look, texel, far - near)
    }

    pub fn render(&mut self, v: &View, lists: &Lists, time: f32, zoom_in: f32, wind: f32) -> Result<(), String> {
        let pipes = self.pipes.clone();
        let Some(pipes) = pipes.get() else { return Ok(()) };
        let filming = self.filming();
        let frame = if filming { None } else {
            match self.gpu.surface.get_current_texture() {
                CurrentSurfaceTexture::Success(t) | CurrentSurfaceTexture::Suboptimal(t) => Some(t),
                CurrentSurfaceTexture::Outdated => {
                    self.gpu.resize(self.canvas);
                    return Ok(());
                }
                CurrentSurfaceTexture::Timeout | CurrentSurfaceTexture::Occluded => return Ok(()),
                _ => return Err("The drawing surface was lost.".into()),
            }
        };
        self.frame_no += 1;
        if self.bones_dirty {
            self.bones_dirty = false;
            let data = std::mem::take(&mut self.bone_data);
            if self.bones.put(&self.gpu, &data) {
                self.rebind();
            }
            self.bone_data = data;
        }
        // --- gather instances
        let mut flat = std::mem::take(&mut self.flat_scratch);
        flat.clear();
        let mut draws: [Vec<Draw>; PASSES] = Default::default();
        for (k, b) in lists.buckets.iter().enumerate() {
            if b.is_empty() {
                continue;
            }
            let (key, pass) = (k / PASSES, k % PASSES);
            draws[pass].push(Draw { model: (key / 3) as ModelId, lod: (key % 3) as u8, first: flat.len() as u32, count: b.len() as u32 });
            flat.extend_from_slice(b);
        }
        if self.insts.put(&self.gpu, bytemuck::cast_slice(&flat)) {
            self.rebind();
        }
        // --- terrain chunks on screen
        let (mut chunks, mut waters, mut seen_chunks) = (std::mem::take(&mut self.chunks_scratch), std::mem::take(&mut self.waters_scratch), std::mem::take(&mut self.seen_scratch));
        chunks.clear();
        waters.clear();
        seen_chunks.clear();
        let quads = if !self.quality.high || zoom_in <= 0.68 { 16 } else { 32 };
        if let Some(l) = &self.land {
            let (cw, ch) = (chunks_in(l.w as i32), chunks_in(l.h as i32));
            let rim = (RIM + CHUNK - 1) / CHUNK;
            for cy in -rim..ch + rim {
                for cx in -rim..cw + rim {
                    let (x, y) = ((cx * CHUNK) as f32, (cy * CHUNK) as f32);
                    let s = CHUNK as f32;
                    if !v.sees(Vec3::new(x + s * 0.5, 2.0, y + s * 0.5), s * 0.75 + 1.5) {
                        continue;
                    }
                    // Beyond the map the ground runs on into the dark.
                    let i = (cy.clamp(0, ch - 1) * cw + cx.clamp(0, cw - 1)) as usize;
                    chunks.push([x, y, s, quads as f32]);
                    if (0..cw).contains(&cx) && (0..ch).contains(&cy) {
                        seen_chunks.push(i);
                    }
                    if l.wet[i] {
                        waters.push([x, y, s, 1.0]);
                    }
                }
            }
        }
        let land_count = chunks.len() as u32;
        let water_count = waters.len() as u32;
        chunks.append(&mut waters);
        if self.chunk_buf.put(&self.gpu, bytemuck::cast_slice(&chunks)) {
            self.bind_ground();
        }
        let mut decal_grown = self.mark_buf.put(&self.gpu, bytemuck::cast_slice(&lists.marks));
        decal_grown |= self.wide_buf.put(&self.gpu, bytemuck::cast_slice(&lists.wides));
        decal_grown |= self.leaf_buf.put(&self.gpu, bytemuck::cast_slice(&lists.leaves));
        if decal_grown {
            self.bind_decals();
        }
        if self.mote_buf.put(&self.gpu, bytemuck::cast_slice(&lists.motes)) {
            self.mote_bg = self.gpu.group(&self.lay.mote, &[(0, self.mote_buf.buf.as_entire_binding())]);
        }
        if self.bar_buf.put(&self.gpu, bytemuck::cast_slice(&lists.bars)) {
            self.bar_bg = self.gpu.group(&self.lay.bar, &[(0, self.bar_buf.buf.as_entire_binding())]);
        }

        // --- uniforms
        let (light_vp, texel, range) = self.light_matrix(v);
        let q = self.quality;
        let size = self.targets.size;
        let (mw, mh) = self.land.as_ref().map_or((1, 1), |l| (l.w, l.h));
        let mut lights = [Lamp::default(); 12];
        let n_lights = if lists.lamps.is_empty() {
            0
        } else if lists.lamps.len() <= 12 {
            for (o, l) in lights.iter_mut().zip(&lists.lamps) {
                *o = *l;
            }
            lists.lamps.len()
        } else {
            let mut near: Vec<&Lamp> = lists.lamps.iter().collect();
            near.sort_by(|a, b| {
                let d = |l: &Lamp| (Vec3::new(l.pos[0], l.pos[1], l.pos[2]) - v.eye).length_squared();
                d(a).total_cmp(&d(b))
            });
            for (o, l) in lights.iter_mut().zip(&near) {
                *o = **l;
            }
            12
        };
        let blur = if q.dof && !filming { (zoom_in - 0.45).max(0.0) * 26.0 * size.1 as f32 / 1080.0 } else { 0.0 };
        let wd = glam::Vec2::new(0.83, 0.55).normalize();
        let data = FrameData {
            view_proj: v.view_proj,
            inv_view_proj: v.view_proj.inverse(),
            light_vp,
            eye: v.eye.extend(time),
            fwd: v.fwd.extend(v.near),
            sun: self.mood.sun_dir.extend(1.0),
            sun_color: self.mood.sun.extend(self.mood.dapple),
            screen: Vec4::new(size.0 as f32, size.1 as f32, 1.0 / size.0 as f32, 1.0 / size.1 as f32),
            map: Vec4::new(mw as f32, mh as f32, 1.0 / mw as f32, 1.0 / mh as f32),
            wind: Vec4::new(wd.x, wd.y, 0.16 * wind, 0.0),
            shadow: Vec4::new(1.0 / q.shadow as f32, texel, 0.055, range),
            opts: Vec4::new(q.ssao as u32 as f32, instar_sim::map::WATER_LEVEL as f32 / 16.0, FINE as f32, q.high as u32 as f32),
            focus: Vec4::new(v.focus, blur, self.mood.exposure, v.proj_scale),
            haze: self.mood.haze.extend(self.mood.haze_density),
            sh: self.sh,
            lights,
            counts: [n_lights as u32, self.frame_no, self.mood.wet.to_bits(), self.mood.rain.to_bits()],
        };
        self.gpu.write(&self.frame, 0, bytemuck::bytes_of(&data));

        // --- passes
        let mut st = Stats { insts: flat.len() as u32, ..Default::default() };
        self.tally.borrow_mut().clear();
        let mut enc = self.gpu.device.create_command_encoder(&Default::default());
        let grid = self.grids.iter().find(|g| g.0 == quads).unwrap();
        let sgrid = self.grids.iter().find(|g| g.0 == 16).unwrap();
        {
            let mut p = enc.begin_render_pass(&RenderPassDescriptor {
                label: Some("shadow"),
                depth_stencil_attachment: Some(depth_clear(&self.shadow, false)),
                ..Default::default()
            });
            if land_count > 0 {
                p.set_bind_group(0, &self.geo, &[]);
                p.set_pipeline(&pipes.shadow_ground);
                p.set_bind_group(1, &self.ground_bg, &[]);
                p.set_index_buffer(sgrid.1.slice(..), IndexFormat::Uint16);
                p.draw_indexed(0..sgrid.2, 0, 0..land_count);
            }
            let sc = if q.ssao { 1 } else { 2 };
            p.set_pipeline(&pipes.shadow_model);
            if q.ssao { self.clutter_pass(&mut p, v, &seen_chunks, zoom_in, Litter::Shadow, &mut st); }
            p.set_bind_group(0, &self.geo, &[]);
            self.models_pass(&mut p, &draws[Pass::Solid as usize], sc, &mut st);
            self.models_pass(&mut p, &draws[Pass::Unit as usize], sc, &mut st);
            p.set_pipeline(&pipes.shadow_cut);
            self.models_pass(&mut p, &draws[Pass::Cut as usize], sc, &mut st);
        }
        if q.ssao {
            let mut p = enc.begin_render_pass(&RenderPassDescriptor {
                label: Some("depth"),
                depth_stencil_attachment: Some(depth_clear(&self.targets.depth, true)),
                ..Default::default()
            });
            p.set_bind_group(0, &self.geo, &[]);
            p.set_pipeline(&pipes.pre_model);
            self.models_pass(&mut p, &draws[Pass::Solid as usize], 0, &mut st);
            self.models_pass(&mut p, &draws[Pass::Unit as usize], 0, &mut st);
            p.set_pipeline(&pipes.pre_cut);
            self.models_pass(&mut p, &draws[Pass::Cut as usize], 0, &mut st);
            if land_count > 0 {
                p.set_pipeline(&pipes.pre_ground);
                p.set_bind_group(1, &self.ground_bg, &[]);
                p.set_index_buffer(grid.1.slice(..), IndexFormat::Uint16);
                p.draw_indexed(0..grid.2, 0, 0..land_count);
            }
            p.set_pipeline(&pipes.pre_model);
            self.clutter_pass(&mut p, v, &seen_chunks, zoom_in, Litter::Depth, &mut st);
        }
        if q.ssao {
            for (pipe, bg, out) in [(&pipes.ssao, &self.targets.ssao_a, &self.targets.ao_a), (&pipes.blur, &self.targets.ssao_b, &self.targets.ao_b)] {
                let mut p = full_pass(&mut enc, "ssao", out, LoadOp::Clear(Color::WHITE));
                p.set_pipeline(pipe);
                p.set_bind_group(0, &self.lite, &[]);
                p.set_bind_group(1, bg, &[]);
                p.draw(0..3, 0..1);
            }
        }
        {
            let sp = if q.ssao { &pipes.scene_ms } else { &pipes.scene_1x };
            let color_att = match &self.targets.color {
                Some(ms) => RenderPassColorAttachment {
                    view: ms,
                    depth_slice: None,
                    resolve_target: Some(&self.targets.resolved),
                    ops: Operations { load: LoadOp::Clear(Color { r: 0.004, g: 0.005, b: 0.005, a: 1.0 }), store: StoreOp::Discard },
                },
                None => RenderPassColorAttachment {
                    view: &self.targets.resolved,
                    depth_slice: None,
                    resolve_target: None,
                    ops: Operations { load: LoadOp::Clear(Color { r: 0.004, g: 0.005, b: 0.005, a: 1.0 }), store: StoreOp::Store },
                },
            };
            let mut p = enc.begin_render_pass(&RenderPassDescriptor {
                label: Some("scene"),
                color_attachments: &[Some(color_att)],
                depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                    view: &self.targets.depth,
                    depth_ops: Some(Operations { load: if q.ssao { LoadOp::Load } else { LoadOp::Clear(1.0) }, store: if q.dof || filming { StoreOp::Store } else { StoreOp::Discard } }),
                    stencil_ops: Some(Operations { load: LoadOp::Clear(0), store: StoreOp::Discard }),
                }),
                ..Default::default()
            });
            p.set_bind_group(0, &self.lit, &[]);
            p.set_stencil_reference(0);
            #[cfg(feature = "film")]
            if let Some(f) = &self.film {
                f.backdrop(&mut p);
            }
            p.set_pipeline(&sp.model);
            self.models_pass(&mut p, &draws[Pass::Solid as usize], 0, &mut st);
            p.set_stencil_reference(1);
            self.models_pass(&mut p, &draws[Pass::Unit as usize], 0, &mut st);
            p.set_stencil_reference(0);
            p.set_pipeline(&sp.cut);
            self.models_pass(&mut p, &draws[Pass::Cut as usize], 0, &mut st);
            if land_count > 0 {
                p.set_pipeline(&sp.ground);
                p.set_bind_group(1, &self.ground_bg, &[]);
                p.set_index_buffer(grid.1.slice(..), IndexFormat::Uint16);
                p.draw_indexed(0..grid.2, 0, 0..land_count);
                st.tris += grid.2 / 3 * land_count;
            }
            // Fallen leaves lie under the loose litter.
            if !lists.leaves.is_empty() && self.leaf_c.is_some() {
                p.set_pipeline(&sp.leaf);
                p.set_bind_group(1, &self.ground_bg, &[]);
                p.set_bind_group(2, &self.decal_bgs[0], &[]);
                p.draw(0..4 * 4 * 6, 0..lists.leaves.len() as u32);
            }
            p.set_pipeline(&sp.model);
            self.clutter_pass(&mut p, v, &seen_chunks, zoom_in, Litter::Lit, &mut st);
            p.set_bind_group(0, &self.lit, &[]);
            if water_count > 0 {
                p.set_pipeline(&sp.water);
                p.set_bind_group(1, &self.ground_bg, &[]);
                p.draw(0..6, land_count..land_count + water_count);
            }
            if land_count > 0 {
                p.set_bind_group(1, &self.ground_bg, &[]);
                for (list, bg, pipe, n) in [(&lists.marks, &self.decal_bgs[1], &sp.mark, 8u32), (&lists.wides, &self.decal_bgs[2], &sp.wide, 24)] {
                    if list.is_empty() {
                        continue;
                    }
                    p.set_pipeline(pipe);
                    p.set_bind_group(2, bg, &[]);
                    p.draw(0..n * n * 6, 0..list.len() as u32);
                }
            }
            p.set_stencil_reference(0);
            if !lists.plain && (q.high || q.clutter > 0.3) {
                p.set_pipeline(&sp.xray);
                self.models_pass(&mut p, &draws[Pass::Unit as usize], 0, &mut st);
            }
            p.set_pipeline(&sp.ghost);
            self.models_pass(&mut p, &draws[Pass::Ghost as usize], 0, &mut st);
            if !lists.motes.is_empty() {
                p.set_pipeline(&sp.mote);
                p.set_bind_group(1, &self.mote_bg, &[]);
                p.draw(0..6, 0..lists.motes.len() as u32);
            }
            if self.mood.rain > 0.0 && land_count > 0 {
                let (drops, crowns) = if q.high { (1000, 280) } else { (350, 100) };
                p.set_pipeline(&sp.splash);
                p.draw(0..6, 0..crowns);
                p.set_pipeline(&sp.rain);
                p.draw(0..6, 0..drops);
            }
        }
        self.stats = st;
        self.flat_scratch = flat;
        self.chunks_scratch = chunks;
        self.waters_scratch = waters;
        self.seen_scratch = seen_chunks;
        let Some(frame) = frame else {
            #[cfg(feature = "film")]
            if let Some(f) = &mut self.film {
                f.add(&self.gpu, &mut enc, &self.lit, &self.targets.resolved, &self.targets.depth_only, &self.white);
            }
            self.gpu.queue.submit([enc.finish()]);
            return Ok(());
        };
        self.post(pipes, &mut enc, &frame.texture.create_view(&Default::default()), lists.bars.len() as u32);
        self.gpu.queue.submit([enc.finish()]);
        self.gpu.queue.present(frame);
        #[cfg(target_arch = "wasm32")]
        self.time_frame();
        Ok(())
    }

    /// Load the film: from now on pictures are added up instead of shown.
    #[cfg(feature = "film")]
    pub fn load_film(&mut self) {
        self.film = Some(crate::film::Reel::new(&self.gpu, &self.lay.lit, self.targets.size));
    }
    /// The finished picture, in a buffer that can be read: half floats, RGBA.
    #[cfg(feature = "film")]
    pub fn develop(&mut self) -> Option<Buffer> {
        let pipes = self.pipes.clone();
        let (pipes, f, t) = (pipes.get()?, self.film.as_ref()?, &self.targets);
        let mut enc = self.gpu.device.create_command_encoder(&Default::default());
        f.mean(&self.gpu, &mut enc, &self.lit, &t.depth_only, &self.white, &t.resolved);
        self.glow(pipes, &mut enc);
        let out = f.develop(&self.gpu, &mut enc, &self.lit, &t.depth_only, &t.resolved, t.bloom.first().map_or(&self.black, |b| &b.0));
        self.gpu.queue.submit([enc.finish()]);
        Some(out)
    }

    fn post(&self, pipes: &Pipes, enc: &mut CommandEncoder, out: &TextureView, bars: u32) {
        self.glow(pipes, enc);
        let t = &self.targets;
        let mut p = full_pass(enc, "final", out, LoadOp::Clear(Color::BLACK));
        p.set_bind_group(0, &self.lite, &[]);
        p.set_bind_group(1, &t.final_bg, &[]);
        p.set_pipeline(&pipes.last);
        p.draw(0..3, 0..1);
        if bars > 0 {
            p.set_pipeline(&pipes.bar);
            p.set_bind_group(2, &self.bar_bg, &[]);
            p.draw(0..6, 0..bars);
        }
    }

    /// Bright spots spill over, in ever wider circles.
    fn glow(&self, pipes: &Pipes, enc: &mut CommandEncoder) {
        let t = &self.targets;
        let mut run = |label, pipe: &RenderPipeline, bg: &BindGroup, out: &TextureView, load| {
            let mut p = full_pass(enc, label, out, load);
            p.set_pipeline(pipe);
            p.set_bind_group(0, &self.lite, &[]);
            p.set_bind_group(1, bg, &[]);
            p.draw(0..3, 0..1);
        };
        let n = t.bloom.len();
        if n == 0 {
            return;
        }
        run("bright", &pipes.bright, &t.bright_bg, &t.bloom[0].0, LoadOp::Clear(Color::BLACK));
        for i in 1..n {
            run("down", &pipes.down, &t.down_bgs[i - 1], &t.bloom[i].0, LoadOp::Clear(Color::BLACK));
        }
        for i in (0..n - 1).rev() {
            run("up", &pipes.up, &t.up_bgs[i], &t.bloom[i].0, LoadOp::Load);
        }
    }

    fn count(&self, m: ModelId, tris: u32, st: &mut Stats) {
        st.draws += 1;
        st.tris += tris;
        let mut t = self.tally.borrow_mut();
        t.resize(self.models.len(), 0);
        t[m as usize] += tris;
    }
    /// The models that cost most, for tuning.
    pub fn heavy(&self) -> String {
        let t = self.tally.borrow();
        let mut v: Vec<(u32, &str)> = t.iter().zip(&self.models).map(|(n, m)| (*n, m.name.as_str())).collect();
        v.sort_unstable_by(|a, b| b.cmp(a));
        v.iter().take(24).map(|(n, m)| format!("{m} {}k", n / 1000)).collect::<Vec<_>>().join(", ")
    }

    /// `coarser` is how many steps of detail shadows can do without.
    fn models_pass(&self, p: &mut RenderPass, draws: &[Draw], coarser: usize, st: &mut Stats) {
        let mut last = ModelId::MAX;
        for d in draws {
            let m = &self.models[d.model as usize];
            if last != d.model {
                p.set_bind_group(1, &m.bind, &[]);
                p.set_vertex_buffer(0, m.vbuf.slice(..));
                p.set_index_buffer(m.ibuf.slice(..), IndexFormat::Uint16);
                last = d.model;
            }
            let l = m.lods[(d.lod as usize + coarser).min(m.lods.len() - 1)];
            p.draw_indexed(l.first_index..l.first_index + l.indices, l.base_vertex, d.first..d.first + d.count);
            self.count(d.model, l.indices / 3 * d.count, st);
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn clutter_pass(&self, p: &mut RenderPass, v: &View, chunks: &[usize], zoom_in: f32, mode: Litter, st: &mut Stats) {
        if self.quality.clutter <= 0.0 { return; }
        let (Some(c), Some(land)) = (&self.clutter, &self.land) else { return };
        let shadow = mode == Litter::Shadow;
        p.set_bind_group(0, if mode == Litter::Lit { &c.lit } else { &c.geo }, &[]);
        // From above all litter is equally far; a film camera also looks along the ground.
        let level = if !self.quality.ssao && zoom_in <= 0.65 { 2 } else if zoom_in > 0.65 { 0 } else if zoom_in > 0.25 { 1 } else { 2 };
        let cw = chunks_in(land.w as i32) as usize;
        let away = |i: usize| {
            let mid = glam::Vec2::new((i % cw) as f32 + 0.5, (i / cw) as f32 + 0.5) * CHUNK as f32;
            (mid.distance(glam::Vec2::new(v.eye.x, v.eye.z)) - CHUNK as f32 * 0.6).max(0.0)
        };
        let mut runs: Vec<(ModelId, usize, u32, u32)> = vec![];
        for i in chunks {
            let far = if self.filming() { away(*i) } else { 0.0 };
            let k = if !self.filming() { level } else if far < 12.0 { 0 } else if far < 30.0 { 1 } else { 2 };
            runs.extend(c.runs[*i].iter().filter(|r| self.models[r.0 as usize].radius > far * 0.0016).map(|r| (r.0, k, r.1, r.2)));
        }
        runs.sort_unstable();
        let mut last = ModelId::MAX;
        for (id, level, first, count) in runs {
            let m = &self.models[id as usize];
            // Crumbs are invisible from far up.
            let px = m.radius * (0.6 + zoom_in * 3.0);
            let min_px = if self.quality.ssao { 0.05 } else if self.quality.high { 0.11 } else { 0.16 };
            if px < min_px || (shadow && m.radius < if self.filming() { 0.04 } else { 0.10 }) {
                continue;
            }
            if last != id {
                p.set_bind_group(1, &m.bind, &[]);
                p.set_vertex_buffer(0, m.vbuf.slice(..));
                p.set_index_buffer(m.ibuf.slice(..), IndexFormat::Uint16);
                last = id;
            }
            let k = level + shadow as usize;
            let l = m.lods[k.min(m.lods.len() - 1)];
            let n = ((count as f32 * self.quality.clutter).ceil() as u32).min(count);
            p.draw_indexed(l.first_index..l.first_index + l.indices, l.base_vertex, first..first + n);
            self.count(id, l.indices / 3 * n, st);
        }
    }
}

// ---------------------------------------------------------------- construction

struct SceneRes<'a> {
    frame: &'a Buffer,
    smp: &'a Sampler,
    rep: &'a Sampler,
    cmp: &'a Sampler,
    shadow: &'a TextureView,
    env: &'a TextureView,
    fow: &'a TextureView,
    height: &'a TextureView,
    dapple: &'a TextureView,
    ao: &'a TextureView,
    insts: &'a Buffer,
    bones: &'a Buffer,
}

fn scene_groups(g: &Gpu, lay: &Layouts, r: &SceneRes) -> (BindGroup, BindGroup) {
    use BindingResource::{Sampler as S, TextureView as T};
    let geo = g.group(&lay.geo, &[
        (0, r.frame.as_entire_binding()),
        (2, S(r.rep)),
        (7, T(r.height)),
        (10, r.insts.as_entire_binding()),
        (11, r.bones.as_entire_binding()),
    ]);
    let lit = g.group(&lay.lit, &[
        (0, r.frame.as_entire_binding()),
        (1, S(r.smp)),
        (2, S(r.rep)),
        (3, S(r.cmp)),
        (4, T(r.shadow)),
        (5, T(r.env)),
        (6, T(r.fow)),
        (7, T(r.height)),
        (8, T(r.dapple)),
        (9, T(r.ao)),
        (10, r.insts.as_entire_binding()),
        (11, r.bones.as_entire_binding()),
    ]);
    (geo, lit)
}

fn model_group(g: &Gpu, lay: &Layouts, info: &Buffer, tex: &[TextureView; 2]) -> BindGroup {
    g.group(&lay.model, &[
        (0, info.as_entire_binding()),
        (1, BindingResource::TextureView(&tex[0])),
        (2, BindingResource::TextureView(&tex[1])),
    ])
}

fn view(t: &Texture) -> TextureView {
    t.create_view(&Default::default())
}

fn depth_clear(v: &TextureView, stencil: bool) -> RenderPassDepthStencilAttachment<'_> {
    RenderPassDepthStencilAttachment {
        view: v,
        depth_ops: Some(Operations { load: LoadOp::Clear(1.0), store: StoreOp::Store }),
        stencil_ops: stencil.then_some(Operations { load: LoadOp::Clear(0), store: StoreOp::Store }),
    }
}

fn full_pass<'a>(enc: &'a mut CommandEncoder, label: &str, out: &TextureView, load: LoadOp<Color>) -> RenderPass<'a> {
    enc.begin_render_pass(&RenderPassDescriptor {
        label: Some(label),
        color_attachments: &[Some(RenderPassColorAttachment {
            view: out,
            depth_slice: None,
            resolve_target: None,
            ops: Operations { load, store: StoreOp::Store },
        })],
        ..Default::default()
    })
}

fn grid(g: &Gpu, n: u32) -> Buffer {
    let mut ix: Vec<u16> = Vec::with_capacity((n * n * 6) as usize);
    for y in 0..n {
        for x in 0..n {
            let a = (y * (n + 1) + x) as u16;
            let b = a + (n + 1) as u16;
            // Alternate the diagonal so slopes have no grain.
            if (x + y) % 2 == 0 {
                ix.extend_from_slice(&[a, b, a + 1, a + 1, b, b + 1]);
            } else {
                ix.extend_from_slice(&[a, b, b + 1, a, b + 1, a + 1]);
            }
        }
    }
    g.buffer_with("grid", bytemuck::cast_slice(&ix), BufferUsages::INDEX)
}

fn make_shadow(g: &Gpu, q: &Quality) -> TextureView {
    view(&g.texture("shadow", &Tex::target(q.shadow, q.shadow, 1, SHADOW)))
}

fn make_targets(g: &Gpu, canvas: (u32, u32), q: &Quality, lay: &Layouts, smp: &Sampler, white: &TextureView, black: &TextureView, dummy_depth_ms: &TextureView) -> Targets {
    let dim = |v: u32| ((v as f32 * q.scale) as u32).clamp(16, 8192);
    let size = (dim(canvas.0), dim(canvas.1));
    let half = (size.0.div_ceil(2), size.1.div_ceil(2));
    let samples = if q.ssao { SAMPLES } else { 1 };
    let color = q.ssao.then(|| view(&g.texture("colour", &Tex { usage: TextureUsages::RENDER_ATTACHMENT, ..Tex::target(size.0, size.1, SAMPLES, HDR) })));
    let depth_tex = g.texture("depth", &Tex::target(size.0, size.1, samples, DEPTH));
    let depth = view(&depth_tex);
    let depth_only = depth_tex.create_view(&TextureViewDescriptor { aspect: TextureAspect::DepthOnly, ..Default::default() });
    let depth_ms = if q.ssao { &depth_only } else { dummy_depth_ms };
    let resolved = view(&g.texture("resolved", &Tex::target(size.0, size.1, 1, HDR)));
    let ao_sz = if q.ssao { half } else { (1, 1) };
    let ao = |l| view(&g.texture(l, &Tex::target(ao_sz.0, ao_sz.1, 1, TextureFormat::R8Unorm)));
    let ao_a = ao("ao a");
    let ao_b = ao("ao b");
    let mut bloom = vec![];
    let mut s = (half.0.div_ceil(2).max(16), half.1.div_ceil(2).max(16));
    let bloom_n = if q.ssao { 4 } else if q.high || q.clutter > 0.25 { 2 } else { 0 };
    for _ in 0..bloom_n {
        bloom.push((view(&g.texture("bloom", &Tex::target(s.0, s.1, 1, HDR))), s));
        if s.0 <= 16 || s.1 <= 16 {
            break;
        }
        s = ((s.0 / 2).max(16), (s.1 / 2).max(16));
    }
    let pbg = |src: &TextureView, bl: &TextureView| {
        g.group(&lay.post, &[
            (0, BindingResource::TextureView(src)),
            (1, BindingResource::Sampler(smp)),
            (2, BindingResource::TextureView(bl)),
            (3, BindingResource::TextureView(depth_ms)),
        ])
    };
    let n = bloom.len();
    let bright_bg = pbg(&resolved, white);
    let down_bgs = (1..n).map(|i| pbg(&bloom[i - 1].0, white)).collect();
    let up_bgs = (0..n.saturating_sub(1)).map(|i| pbg(&bloom[i + 1].0, white)).collect();
    let final_bg = pbg(&resolved, bloom.first().map_or(black, |b| &b.0));
    let ssao_a = g.group(&lay.ssao, &[(0, BindingResource::TextureView(depth_ms)), (1, BindingResource::TextureView(white))]);
    let ssao_b = g.group(&lay.ssao, &[(0, BindingResource::TextureView(depth_ms)), (1, BindingResource::TextureView(&ao_a))]);
    Targets { size, color, depth, depth_only, resolved, ao_a, ao_b, bloom, ssao_a, ssao_b, bright_bg, down_bgs, up_bgs, final_bg }
}

fn make_env(g: &Gpu, m: &sky::Mood) -> (TextureView, [Vec4; 9]) {
    let s = sky::build(m);
    let t = g.texture("surroundings", &Tex::data(sky::W as u32, sky::H as u32, sky::MIPS as u32, HDR));
    for (k, px) in s.mips.iter().enumerate() {
        let data: Vec<u16> = px.iter().flat_map(|c| [half(c.x), half(c.y), half(c.z), half(1.0)]).collect();
        g.write_texture(&t, k as u32, 0, ((sky::W >> k) as u32, (sky::H >> k) as u32), 8, bytemuck::cast_slice(&data));
    }
    (view(&t), s.sh)
}

struct Modules {
    model: ShaderModule,
    ground: ShaderModule,
    decal: ShaderModule,
    fx: ShaderModule,
    rain: ShaderModule,
    ssao: ShaderModule,
    post: ShaderModule,
}
impl Modules {
    fn new(g: &Gpu) -> Modules {
        Modules {
            model: g.shader("model", shaders::model()),
            ground: g.shader("ground", shaders::terrain()),
            decal: g.shader("decal", shaders::decal()),
            fx: g.shader("fx", shaders::fx()),
            rain: g.shader("rain", shaders::rain()),
            ssao: g.shader("ssao", shaders::ssao()),
            post: g.shader("post", shaders::post()),
        }
    }
}

fn build_pipes(d: &Device, format: TextureFormat, lay: &Layouts, m: &Modules) -> Pipes {

    let attrs = vertex_attr_array![0 => Unorm16x4, 1 => Snorm16x4, 2 => Unorm16x2, 3 => Uint8x4, 4 => Uint8x4];
    let vb = VertexBufferLayout { array_stride: VERTEX_SIZE, step_mode: VertexStepMode::Vertex, attributes: &attrs };

    let premul = BlendState::PREMULTIPLIED_ALPHA_BLENDING;
    let add = BlendState {
        color: BlendComponent { src_factor: BlendFactor::One, dst_factor: BlendFactor::One, operation: BlendOperation::Add },
        alpha: BlendComponent::REPLACE,
    };
    struct Spec<'a> {
        name: &'a str,
        module: &'a ShaderModule,
        vs: &'a str,
        fs: Option<&'a str>,
        groups: &'a [Option<&'a BindGroupLayout>],
        mesh: bool,
        color: Option<(TextureFormat, Option<BlendState>)>,
        depth: Option<DepthStencilState>,
        samples: u32,
        a2c: bool,
    }
    let make = |s: Spec| {
        let layout = d.create_pipeline_layout(&PipelineLayoutDescriptor { label: Some(s.name), bind_group_layouts: s.groups, immediate_size: 0 });
        let targets = [s.color.map(|(format, blend)| ColorTargetState { format, blend, write_mask: ColorWrites::ALL })];
        let bufs = [Some(vb.clone())];
        d.create_render_pipeline(&RenderPipelineDescriptor {
            label: Some(s.name),
            layout: Some(&layout),
            vertex: VertexState {
                module: s.module,
                entry_point: Some(s.vs),
                compilation_options: Default::default(),
                buffers: if s.mesh { &bufs } else { &[] },
            },
            primitive: PrimitiveState::default(),
            depth_stencil: s.depth,
            multisample: MultisampleState { count: s.samples, mask: !0, alpha_to_coverage_enabled: s.a2c },
            fragment: s.fs.map(|f| FragmentState {
                module: s.module,
                entry_point: Some(f),
                compilation_options: Default::default(),
                targets: if s.color.is_some() { &targets } else { &[] },
            }),
            multiview_mask: None,
            cache: None,
        })
    };
    let depth = |format, write, compare, stencil: StencilState| DepthStencilState {
        format,
        depth_write_enabled: Some(write),
        depth_compare: Some(compare),
        stencil,
        bias: DepthBiasState::default(),
    };
    let plain = StencilState::default;
    let stamp = |op, compare| {
        let f = StencilFaceState { compare, fail_op: StencilOperation::Keep, depth_fail_op: StencilOperation::Keep, pass_op: op };
        StencilState { front: f, back: f, read_mask: 0xff, write_mask: 0xff }
    };
    let shade = || {
        let mut s = depth(SHADOW, true, CompareFunction::LessEqual, plain());
        s.bias = DepthBiasState { constant: 2, slope_scale: 1.6, clamp: 0.0 };
        Some(s)
    };
    let pre = || Some(depth(DEPTH, true, CompareFunction::LessEqual, plain()));
    let lit = Some((HDR, None));
    let over = Some((HDR, Some(premul)));
    let read = || Some(depth(DEPTH, false, CompareFunction::LessEqual, plain()));

    let gm = &[Some(&lay.geo), Some(&lay.model)][..];
    let gg = &[Some(&lay.geo), Some(&lay.ground)][..];
    let lm = &[Some(&lay.lit), Some(&lay.model)][..];
    let lg = &[Some(&lay.lit), Some(&lay.ground)][..];
    let ld = &[Some(&lay.lit), Some(&lay.ground), Some(&lay.decal)][..];
    let lp = &[Some(&lay.lit), Some(&lay.mote)][..];
    let lo = &[Some(&lay.lit)][..];
    let ss = &[Some(&lay.lite), Some(&lay.ssao)][..];
    let po = &[Some(&lay.lite), Some(&lay.post)][..];
    let pb = &[Some(&lay.lite), Some(&lay.post), Some(&lay.bar)][..];

    let model = |name, module, vs, fs, groups, color, depth, samples, a2c| {
        make(Spec { name, module, vs, fs, groups, mesh: true, color, depth, samples, a2c })
    };
    let flat = |name, module, vs, fs, groups, color, depth, samples| {
        make(Spec { name, module, vs, fs, groups, mesh: false, color, depth, samples, a2c: false })
    };
    let ao = Some((TextureFormat::R8Unorm, None));
    let make_scene = |samples: u32| {
        let a2c = samples > 1;
        ScenePipes {
            ground: flat("ground", &m.ground, "vs_ground", Some("fs_ground"), lg, lit, pre(), samples),
            model: model(
                "model",
                &m.model,
                "vs_main",
                Some("fs_main"),
                lm,
                lit,
                Some(depth(DEPTH, true, CompareFunction::LessEqual, stamp(StencilOperation::Replace, CompareFunction::Always))),
                samples,
                a2c,
            ),
            cut: model("model cut", &m.model, "vs_main", Some("fs_cut"), lm, lit, pre(), samples, a2c),
            xray: model(
                "x-ray",
                &m.model,
                "vs_main",
                Some("fs_xray"),
                lm,
                over,
                Some(depth(DEPTH, false, CompareFunction::Greater, stamp(StencilOperation::IncrementClamp, CompareFunction::Equal))),
                samples,
                false,
            ),
            ghost: model("ghost", &m.model, "vs_main", Some("fs_main"), lm, Some((HDR, Some(BlendState::ALPHA_BLENDING))), pre(), samples, false),
            water: flat("water", &m.ground, "vs_water", Some("fs_water"), lg, over, read(), samples),
            mark: flat("mark", &m.decal, "vs_mark", Some("fs_mark"), ld, over, read(), samples),
            wide: flat("wide mark", &m.decal, "vs_wide", Some("fs_mark"), ld, over, read(), samples),
            leaf: flat("fallen leaf", &m.decal, "vs_leaf", Some("fs_leaf"), ld, over, read(), samples),
            mote: flat("mote", &m.fx, "vs_mote", Some("fs_mote"), lp, over, read(), samples),
            rain: flat("rain", &m.rain, "vs_rain", Some("fs_rain"), lo, over, read(), samples),
            splash: flat("splash", &m.rain, "vs_splash", Some("fs_splash"), lo, over, read(), samples),
        }
    };
    Pipes {
        shadow_model: model("shadow model", &m.model, "vs_shadow", None, gm, None, shade(), 1, false),
        shadow_cut: model("shadow cut", &m.model, "vs_shadow", Some("fs_depth_cut"), gm, None, shade(), 1, false),
        shadow_ground: flat("shadow ground", &m.ground, "vs_ground_shadow", None, gg, None, shade(), 1),
        pre_model: model("depth model", &m.model, "vs_depth", None, gm, None, pre(), SAMPLES, false),
        pre_cut: model("depth cut", &m.model, "vs_depth", Some("fs_depth_cut"), gm, None, pre(), SAMPLES, false),
        pre_ground: flat("depth ground", &m.ground, "vs_ground", None, gg, None, pre(), SAMPLES),
        ssao: flat("ssao", &m.ssao, "vs_full", Some("fs_ssao"), ss, ao, None, 1),
        blur: flat("ssao blur", &m.ssao, "vs_full", Some("fs_blur"), ss, ao, None, 1),
        scene_1x: make_scene(1),
        scene_ms: make_scene(SAMPLES),
        bright: flat("bright", &m.post, "vs_full", Some("fs_bright"), po, lit, None, 1),
        down: flat("down", &m.post, "vs_full", Some("fs_down"), po, lit, None, 1),
        up: flat("up", &m.post, "vs_full", Some("fs_up"), po, Some((HDR, Some(add))), None, 1),
        last: flat("final", &m.post, "vs_full", Some("fs_final"), po, Some((format, None)), None, 1),
        bar: flat("bar", &m.post, "vs_bar", Some("fs_bar"), pb, Some((format, Some(BlendState::ALPHA_BLENDING))), None, 1),
    }
}
