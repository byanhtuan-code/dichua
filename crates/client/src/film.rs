//! A camera for films: the same world and the same shaders, but a free eye
//! behind a real lens, and as many looks at every picture as it takes. The
//! looks differ a little in time, in the spot on the lens, in the angle of the
//! sun and within the pixel. Their mean has motion blur, depth of field, soft
//! shadows and smooth edges, all at once. Only in builds with `--features film`.

use crate::gpu::*;
use crate::render::View;
use crate::shaders;
use bytemuck::{Pod, Zeroable};
use glam::{Mat4, Vec2, Vec3, Vec4};
use std::f32::consts::TAU;
use wgpu::*;

#[derive(Clone, Copy, Debug)]
pub struct Lens {
    pub eye: Vec3,
    pub at: Vec3,
    /// Radians.
    pub roll: f32,
    /// Degrees, from the top of the picture to the bottom.
    pub fov: f32,
    /// Distance at which things are sharp.
    pub focus: f32,
    /// Radius of the opening, in tiles.
    pub aperture: f32,
    /// Radius of the ground that gets sun shadows.
    pub reach: f32,
    /// Nothing nearer than this is drawn.
    pub near: f32,
}

/// The view of one look, and how to get from a pixel to its ray.
pub struct Look {
    pub view: View,
    pub right: Vec3,
    pub up: Vec3,
    pub shift: Vec3,
}

/// The k-th of evenly scattered points in the unit square.
fn spread(k: u32, a: f64, b: f64) -> Vec2 {
    Vec2::new((0.5 + k as f64 * a).fract() as f32, (0.5 + k as f64 * b).fract() as f32)
}
pub fn disc(k: u32, a: f64, b: f64) -> Vec2 {
    let p = spread(k, a, b);
    Vec2::from_angle(p.y * TAU) * p.x.sqrt()
}

impl Lens {
    pub fn read(v: &[f32]) -> Lens {
        Lens { eye: Vec3::new(v[0], v[1], v[2]), at: Vec3::new(v[3], v[4], v[5]), roll: v[6], fov: v[7], focus: v[8].max(0.05), aperture: v[9], reach: v[10], near: v[11] }
    }

    pub fn look(&self, size: Vec2, k: u32) -> Look {
        let fwd = (self.at - self.eye).normalize();
        let flat = fwd.cross(Vec3::Y).normalize_or(Vec3::X);
        let (s, c) = self.roll.sin_cos();
        let above = flat.cross(fwd);
        let (right, up) = (flat * c + above * s, above * c - flat * s);
        let t = (self.fov.to_radians() * 0.5).tan();
        let aspect = size.x / size.y;
        let spot = disc(k, 0.754_877_666_246_69, 0.569_840_290_998_05) * self.aperture;
        let eye = self.eye + right * spot.x + up * spot.y;
        // Whatever is in focus stays where it is on the film.
        let mut bend = Mat4::IDENTITY;
        bend.z_axis = Vec4::new(-spot.x / self.focus, -spot.y / self.focus, 1.0, 0.0);
        // Two dice make a soft filter a good pixel wide.
        let (a, b) = (spread(k, 0.618_033_988_75, 0.381_966_011_25 * 0.7), spread(k + 77, 0.324_717_957_2, 0.856_674_883_9));
        let jit = (a + b - 1.0) * 0.85;
        let nudge = Mat4::from_translation(Vec3::new(jit.x * 2.0 / size.x, jit.y * 2.0 / size.y, 0.0));
        let proj = Mat4::perspective_infinite_rh(self.fov.to_radians(), aspect, self.near);
        let vp = nudge * proj * bend * Mat4::look_to_rh(eye, fwd, up);
        let row = |i: usize| vp.row(i);
        let norm = |p: Vec4| p / Vec3::new(p.x, p.y, p.z).length();
        let planes = [norm(row(3) + row(0)), norm(row(3) - row(0)), norm(row(3) + row(1)), norm(row(3) - row(1)), norm(row(2))];
        let ahead = Vec3::new(fwd.x, 0.0, fwd.z).normalize_or_zero() * (1.0 - fwd.y.abs());
        // Looking down, the lit patch lies under the middle of the picture.
        let foot = if fwd.y < -0.2 { self.eye + fwd * ((self.eye.y - 1.0) / -fwd.y).min(self.reach * 3.0) } else { self.eye + ahead * self.reach * 0.8 };
        let view = View {
            view_proj: vp,
            eye,
            fwd,
            near: self.near,
            proj_scale: 0.5 / t,
            focus: self.focus,
            planes,
            corners: [Vec2::ZERO; 4],
            lit: Some((Vec3::new(foot.x, 1.0, foot.z), self.reach)),
        };
        Look { view, right: right * t * aspect, up: up * t, shift: -(right * spot.x + up * spot.y) / self.focus }
    }
}

/// Mirrors `Film` in film.wgsl.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct Stock {
    pub right: [f32; 4],
    pub up: [f32; 4],
    pub shift: [f32; 4],
    pub air: [f32; 4],
    pub beam: [f32; 4],
    pub back: [f32; 4],
    pub tint: [f32; 4],
    pub dev: [f32; 4],
    pub lift: [f32; 4],
    pub gain: [f32; 4],
    pub lens: [f32; 4],
}
impl Default for Stock {
    fn default() -> Self {
        Stock {
            right: [0.0; 4],
            up: [0.0; 4],
            shift: [0.0; 4],
            air: [0.0, 0.6, 0.25, 40.0],
            beam: [1.0, 1.0, 1.0, 0.5],
            back: [1.0, 1.0, 60.0, 3.0],
            tint: [1.0, 1.0, 1.0, 0.09],
            dev: [1.0, 0.2, 0.5, 0.0],
            lift: [0.0; 4],
            gain: [1.0; 4],
            lens: [0.0; 4],
        }
    }
}

/// The film in the camera.
pub struct Reel {
    pub stock: Stock,
    size: (u32, u32),
    looks: u32,
    uni: Buffer,
    mixed: TextureView,
    sums: [TextureView; 2],
    out: Texture,
    lay: BindGroupLayout,
    own: BindGroup,
    blank: TextureView,
    far: RenderPipeline,
    air: RenderPipeline,
    add: RenderPipeline,
    mean: RenderPipeline,
    dev: RenderPipeline,
}

impl Reel {
    pub fn new(g: &Gpu, lit: &BindGroupLayout, size: (u32, u32)) -> Reel {
        const F: ShaderStages = ShaderStages::FRAGMENT;
        use TextureViewDimension::D2;
        let d = &g.device;
        let sum = TextureFormat::Rgba32Float;
        let lay_u = d.create_bind_group_layout(&BindGroupLayoutDescriptor { label: Some("film"), entries: &[uniform(0, F)] });
        let lay = d.create_bind_group_layout(&BindGroupLayoutDescriptor {
            label: Some("looks"),
            entries: &[
                tex(0, F, D2, true),
                tex_of(1, F, D2, TextureSampleType::Depth, true),
                tex_of(2, F, D2, TextureSampleType::Float { filterable: false }, false),
                tex(3, F, D2, true),
            ],
        });
        let m = g.shader("film", shaders::film());
        let pipe = |name, vs, fs, format, far: bool| {
            let groups = [Some(lit), Some(&lay_u), Some(&lay)];
            let layout = d.create_pipeline_layout(&PipelineLayoutDescriptor { label: Some(name), bind_group_layouts: if far { &groups[..2] } else { &groups }, immediate_size: 0 });
            d.create_render_pipeline(&RenderPipelineDescriptor {
                label: Some(name),
                layout: Some(&layout),
                vertex: VertexState { module: &m, entry_point: Some(vs), compilation_options: Default::default(), buffers: &[] },
                primitive: PrimitiveState::default(),
                depth_stencil: far.then(|| DepthStencilState {
                    format: DEPTH,
                    depth_write_enabled: Some(false),
                    depth_compare: Some(CompareFunction::LessEqual),
                    stencil: StencilState::default(),
                    bias: DepthBiasState::default(),
                }),
                multisample: MultisampleState { count: if far { SAMPLES } else { 1 }, mask: !0, alpha_to_coverage_enabled: false },
                fragment: Some(FragmentState { module: &m, entry_point: Some(fs), compilation_options: Default::default(), targets: &[Some(ColorTargetState { format, blend: None, write_mask: ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            })
        };
        let view = |t: &Texture| t.create_view(&Default::default());
        let target = |label, format| g.texture(label, &Tex::target(size.0, size.1, 1, format));
        let uni = g.buffer("film", std::mem::size_of::<Stock>() as u64, BufferUsages::UNIFORM);
        let out = g.texture("print", &Tex { usage: TextureUsages::RENDER_ATTACHMENT | TextureUsages::COPY_SRC, ..Tex::target(size.0, size.1, 1, HDR) });
        Reel {
            stock: Stock::default(),
            size,
            looks: 0,
            own: g.group(&lay_u, &[(0, uni.as_entire_binding())]),
            uni,
            mixed: view(&target("one look", HDR)),
            sums: [view(&target("sum a", sum)), view(&target("sum b", sum))],
            blank: view(&g.texture("blank", &Tex::target(1, 1, 1, sum))),
            out,
            far: pipe("backdrop", "vs_far", "fs_far", HDR, true),
            air: pipe("air", "vs_full", "fs_air", HDR, false),
            add: pipe("add", "vs_full", "fs_add", sum, false),
            mean: pipe("mean", "vs_full", "fs_mean", HDR, false),
            dev: pipe("develop", "vs_full", "fs_develop", HDR, false),
            lay,
        }
    }

    pub fn size(&self) -> (u32, u32) {
        self.size
    }
    /// Start a new picture.
    pub fn open(&mut self) {
        self.looks = 0;
    }
    /// What the shaders have to know about the look that comes next.
    pub fn aim(&mut self, g: &Gpu, l: &Look, lens: &Lens, k: u32, n: u32) {
        let s = &mut self.stock;
        s.right = l.right.extend(k as f32).to_array();
        s.up = l.up.extend(n as f32).to_array();
        // One look stands for a patch of the lens as wide as its share of it.
        let px = lens.aperture / lens.focus / (2.0 * l.up.length()) * self.size.1 as f32;
        s.shift = l.shift.extend(px * (1.0 / n as f32).sqrt() * 1.25).to_array();
        s.lens[0] = lens.aperture / lens.focus;
        g.write(&self.uni, 0, bytemuck::bytes_of(s));
    }
    pub fn backdrop(&self, p: &mut RenderPass) {
        p.set_pipeline(&self.far);
        p.set_bind_group(1, &self.own, &[]);
        p.draw(0..3, 0..1);
    }

    fn pass(&self, g: &Gpu, enc: &mut CommandEncoder, pipe: &RenderPipeline, lit: &BindGroup, from: [&TextureView; 4], to: &TextureView) {
        let bg = g.group(&self.lay, &[0, 1, 2, 3].map(|i| (i as u32, BindingResource::TextureView(from[i]))));
        let mut p = enc.begin_render_pass(&RenderPassDescriptor {
            label: Some("film"),
            color_attachments: &[Some(RenderPassColorAttachment { view: to, depth_slice: None, resolve_target: None, ops: Operations { load: LoadOp::Clear(Color::BLACK), store: StoreOp::Store } })],
            ..Default::default()
        });
        p.set_pipeline(pipe);
        p.set_bind_group(0, lit, &[]);
        p.set_bind_group(1, &self.own, &[]);
        p.set_bind_group(2, &bg, &[]);
        p.draw(0..3, 0..1);
    }
    /// Add what has just been drawn to the picture.
    pub fn add(&mut self, g: &Gpu, enc: &mut CommandEncoder, lit: &BindGroup, scene: &TextureView, depth: &TextureView, white: &TextureView) {
        self.pass(g, enc, &self.air, lit, [scene, depth, &self.blank, white], &self.mixed);
        let (old, new) = (self.looks as usize % 2, (self.looks as usize + 1) % 2);
        let old = if self.looks == 0 { &self.blank } else { &self.sums[old] };
        self.pass(g, enc, &self.add, lit, [&self.mixed, depth, old, white], &self.sums[new]);
        self.looks += 1;
    }
    /// The mean of all looks goes where the ordinary picture would be.
    pub fn mean(&self, g: &Gpu, enc: &mut CommandEncoder, lit: &BindGroup, depth: &TextureView, white: &TextureView, to: &TextureView) {
        self.pass(g, enc, &self.mean, lit, [&self.mixed, depth, &self.sums[self.looks as usize % 2], white], to);
    }
    pub fn develop(&self, g: &Gpu, enc: &mut CommandEncoder, lit: &BindGroup, depth: &TextureView, picture: &TextureView, glow: &TextureView) -> Buffer {
        self.pass(g, enc, &self.dev, lit, [picture, depth, &self.blank, glow], &self.out.create_view(&Default::default()));
        let row = (self.size.0 * 8).next_multiple_of(256);
        let buf = g.device.create_buffer(&BufferDescriptor { label: Some("print"), size: (row * self.size.1) as u64, usage: BufferUsages::COPY_DST | BufferUsages::MAP_READ, mapped_at_creation: false });
        enc.copy_texture_to_buffer(
            self.out.as_image_copy(),
            TexelCopyBufferInfo { buffer: &buf, layout: TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: None } },
            Extent3d { width: self.size.0, height: self.size.1, depth_or_array_layers: 1 },
        );
        buf
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_in_focus_stays_put() {
        let l = Lens { eye: Vec3::new(3.0, 1.2, 4.0), at: Vec3::new(8.0, 0.4, 9.0), roll: 0.1, fov: 24.0, focus: 5.0, aperture: 0.2, reach: 20.0, near: 0.05 };
        let size = Vec2::new(1920.0, 1080.0);
        let px = |k: u32, p: Vec3| {
            let c = l.look(size, k).view.view_proj * p.extend(1.0);
            Vec2::new(c.x / c.w, c.y / c.w) * size * 0.5
        };
        let fwd = (l.at - l.eye).normalize();
        let (sharp, soft) = (l.eye + fwd * 5.0, l.eye + fwd * 25.0);
        let mean = |p: Vec3| (0..64).map(|k| px(k, p)).sum::<Vec2>() / 64.0;
        let wide = |p: Vec3| (0..64).map(|k| px(k, p).distance(mean(p))).fold(0.0, f32::max);
        assert!(wide(sharp) < 1.4, "{}", wide(sharp));
        assert!(wide(soft) > 40.0, "{}", wide(soft));
        assert!(mean(soft).length() < 4.0, "{}", mean(soft));
        // The ray through the middle of the picture meets the focus plane there.
        let k = l.look(size, 5);
        assert!((k.view.eye + (k.view.fwd + k.shift) * 5.0).distance(sharp) < 0.01);
    }
}
