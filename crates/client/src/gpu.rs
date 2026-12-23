//! Device setup and small helpers over wgpu.

use wgpu::*;

pub const HDR: TextureFormat = TextureFormat::Rgba16Float;
pub const DEPTH: TextureFormat = TextureFormat::Depth24PlusStencil8;
pub const SHADOW: TextureFormat = TextureFormat::Depth32Float;
pub const SAMPLES: u32 = 4;

pub struct Gpu {
    pub device: Device,
    pub queue: Queue,
    pub surface: Surface<'static>,
    pub format: TextureFormat,
    pub adapter: String,
    blit: std::cell::RefCell<Vec<(TextureFormat, RenderPipeline)>>,
    blit_layout: BindGroupLayout,
    blit_module: ShaderModule,
    linear: Sampler,
}

const BLIT: &str = "
@group(0) @binding(0) var t: texture_2d<f32>;
@group(0) @binding(1) var s: sampler;
struct O { @builtin(position) p: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> O {
    let p = vec2f(f32(i32(i & 1u) * 4 - 1), f32(i32(i >> 1u) * 4 - 1));
    return O(vec4f(p, 0.0, 1.0), vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5));
}
@fragment fn fs(o: O) -> @location(0) vec4f { return textureSampleLevel(t, s, o.uv, 0.0); }
";

impl Gpu {
    /// Must run inside the browser; `target` is the canvas.
    pub async fn new(target: SurfaceTarget<'static>, size: (u32, u32)) -> Result<Gpu, String> {
        let mut desc = InstanceDescriptor::new_without_display_handle();
        desc.backends = Backends::BROWSER_WEBGPU;
        let instance = Instance::new(desc);
        let surface = instance.create_surface(target).map_err(|e| format!("No drawing surface: {e}"))?;
        let adapter = instance
            .request_adapter(&RequestAdapterOptions {
                power_preference: PowerPreference::HighPerformance,
                compatible_surface: Some(&surface),
                ..Default::default()
            })
            .await
            .map_err(|_| "This browser offers no WebGPU adapter.".to_string())?;
        let have = adapter.limits();
        let mut limits = Limits::default();
        limits.max_texture_dimension_2d = have.max_texture_dimension_2d.min(8192);
        limits.max_storage_buffer_binding_size = have.max_storage_buffer_binding_size;
        limits.max_buffer_size = have.max_buffer_size;
        let (device, queue) = adapter
            .request_device(&DeviceDescriptor {
                label: Some("instar"),
                required_features: Features::empty(),
                required_limits: limits,
                ..Default::default()
            })
            .await
            .map_err(|e| format!("WebGPU device refused: {e}"))?;
        let caps = surface.get_capabilities(&adapter);
        // Tone mapping writes display-encoded colour itself, so avoid an sRGB target.
        let format = caps.formats.iter().copied().find(|f| *f == f.remove_srgb_suffix()).unwrap_or(caps.formats[0]);
        surface.configure(&device, &surface_config(format, size));
        let info = adapter.get_info();
        let blit_module = device.create_shader_module(ShaderModuleDescriptor {
            label: Some("blit"),
            source: ShaderSource::Wgsl(BLIT.into()),
        });
        let blit_layout = device.create_bind_group_layout(&BindGroupLayoutDescriptor {
            label: Some("blit"),
            entries: &[tex(0, ShaderStages::FRAGMENT, TextureViewDimension::D2, true), sampler(1, ShaderStages::FRAGMENT, SamplerBindingType::Filtering)],
        });
        let linear = device.create_sampler(&SamplerDescriptor {
            mag_filter: FilterMode::Linear,
            min_filter: FilterMode::Linear,
            ..Default::default()
        });
        Ok(Gpu {
            adapter: format!("{} {}", info.name, info.driver_info).trim().to_string(),
            device,
            queue,
            surface,
            format,
            blit: Default::default(),
            blit_layout,
            blit_module,
            linear,
        })
    }

    pub fn resize(&self, size: (u32, u32)) {
        self.surface.configure(&self.device, &surface_config(self.format, size));
    }

    pub fn shader(&self, label: &str, src: String) -> ShaderModule {
        self.device.create_shader_module(ShaderModuleDescriptor {
            label: Some(label),
            source: ShaderSource::Wgsl(src.into()),
        })
    }

    pub fn buffer(&self, label: &str, size: u64, usage: BufferUsages) -> Buffer {
        self.device.create_buffer(&BufferDescriptor {
            label: Some(label),
            size: size.max(16).next_multiple_of(16),
            usage: usage | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        })
    }

    pub fn buffer_with(&self, label: &str, data: &[u8], usage: BufferUsages) -> Buffer {
        let b = self.buffer(label, data.len() as u64, usage);
        self.write(&b, 0, data);
        b
    }

    /// WebGPU writes come in multiples of four bytes.
    pub fn write(&self, b: &Buffer, at: u64, data: &[u8]) {
        if data.is_empty() {
            return;
        }
        let whole = data.len() & !3;
        self.queue.write_buffer(b, at, &data[..whole]);
        if whole < data.len() {
            let mut tail = [0u8; 4];
            tail[..data.len() - whole].copy_from_slice(&data[whole..]);
            self.queue.write_buffer(b, at + whole as u64, &tail);
        }
    }

    pub fn texture(&self, label: &str, d: &Tex) -> Texture {
        self.device.create_texture(&TextureDescriptor {
            label: Some(label),
            size: Extent3d { width: d.w.max(1), height: d.h.max(1), depth_or_array_layers: d.layers },
            mip_level_count: d.mips,
            sample_count: d.samples,
            dimension: TextureDimension::D2,
            format: d.format,
            usage: d.usage,
            view_formats: &[],
            texture_binding_view_dimension: None,
        })
    }

    pub fn write_texture(&self, t: &Texture, mip: u32, layer: u32, size: (u32, u32), bytes_per_texel: u32, data: &[u8]) {
        self.queue.write_texture(
            TexelCopyTextureInfo { texture: t, mip_level: mip, origin: Origin3d { x: 0, y: 0, z: layer }, aspect: TextureAspect::All },
            data,
            TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(size.0 * bytes_per_texel), rows_per_image: Some(size.1) },
            Extent3d { width: size.0, height: size.1, depth_or_array_layers: 1 },
        );
    }

    #[cfg(target_arch = "wasm32")]
    pub fn copy_bitmap(&self, bmp: &web_sys::ImageBitmap, t: &Texture, layer: u32) {
        self.queue.copy_external_image_to_texture(
            &CopyExternalImageSourceInfo { source: ExternalImageSource::ImageBitmap(bmp.clone()), origin: Origin2d::ZERO, flip_y: false },
            CopyExternalImageDestInfo {
                texture: t,
                mip_level: 0,
                origin: Origin3d { x: 0, y: 0, z: layer },
                aspect: TextureAspect::All,
                color_space: PredefinedColorSpace::Srgb,
                premultiplied_alpha: false,
            },
            Extent3d { width: bmp.width(), height: bmp.height(), depth_or_array_layers: 1 },
        );
        self.make_mips(t, layer);
    }

    /// Fill mips 1.. of one layer by repeated halving.
    pub fn make_mips(&self, t: &Texture, layer: u32) {
        let f = t.format();
        if !self.blit.borrow().iter().any(|(g, _)| *g == f) {
            let layout = self.device.create_pipeline_layout(&PipelineLayoutDescriptor {
                label: None,
                bind_group_layouts: &[Some(&self.blit_layout)],
                immediate_size: 0,
            });
            let p = self.device.create_render_pipeline(&RenderPipelineDescriptor {
                label: Some("mip"),
                layout: Some(&layout),
                vertex: VertexState { module: &self.blit_module, entry_point: Some("vs"), compilation_options: Default::default(), buffers: &[] },
                primitive: Default::default(),
                depth_stencil: None,
                multisample: Default::default(),
                fragment: Some(FragmentState {
                    module: &self.blit_module,
                    entry_point: Some("fs"),
                    compilation_options: Default::default(),
                    targets: &[Some(f.into())],
                }),
                multiview_mask: None,
                cache: None,
            });
            self.blit.borrow_mut().push((f, p));
        }
        let pipes = self.blit.borrow();
        let pipe = &pipes.iter().find(|(g, _)| *g == f).unwrap().1;
        let mut enc = self.device.create_command_encoder(&Default::default());
        let view = |m: u32| {
            t.create_view(&TextureViewDescriptor {
                dimension: Some(TextureViewDimension::D2),
                base_mip_level: m,
                mip_level_count: Some(1),
                base_array_layer: layer,
                array_layer_count: Some(1),
                ..Default::default()
            })
        };
        for m in 1..t.mip_level_count() {
            let bg = self.device.create_bind_group(&BindGroupDescriptor {
                label: None,
                layout: &self.blit_layout,
                entries: &[
                    BindGroupEntry { binding: 0, resource: BindingResource::TextureView(&view(m - 1)) },
                    BindGroupEntry { binding: 1, resource: BindingResource::Sampler(&self.linear) },
                ],
            });
            let out = view(m);
            let mut pass = enc.begin_render_pass(&RenderPassDescriptor {
                label: Some("mip"),
                color_attachments: &[Some(RenderPassColorAttachment {
                    view: &out,
                    depth_slice: None,
                    resolve_target: None,
                    ops: Operations { load: LoadOp::Clear(Color::BLACK), store: StoreOp::Store },
                })],
                ..Default::default()
            });
            pass.set_pipeline(pipe);
            pass.set_bind_group(0, &bg, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([enc.finish()]);
    }

    pub fn group(&self, layout: &BindGroupLayout, res: &[(u32, BindingResource)]) -> BindGroup {
        let entries: Vec<_> = res.iter().map(|(b, r)| BindGroupEntry { binding: *b, resource: r.clone() }).collect();
        self.device.create_bind_group(&BindGroupDescriptor { label: None, layout, entries: &entries })
    }
}

fn surface_config(format: TextureFormat, size: (u32, u32)) -> SurfaceConfiguration {
    SurfaceConfiguration {
        usage: TextureUsages::RENDER_ATTACHMENT,
        format,
        width: size.0.max(1),
        height: size.1.max(1),
        present_mode: PresentMode::Fifo,
        desired_maximum_frame_latency: 2,
        alpha_mode: CompositeAlphaMode::Opaque,
        view_formats: vec![],
        color_space: Default::default(),
    }
}

pub struct Tex {
    pub w: u32,
    pub h: u32,
    pub layers: u32,
    pub mips: u32,
    pub samples: u32,
    pub format: TextureFormat,
    pub usage: TextureUsages,
}

impl Tex {
    /// Something loaded from an image.
    pub fn image(size: u32, layers: u32, format: TextureFormat) -> Tex {
        Tex {
            w: size,
            h: size,
            layers,
            mips: 32 - size.max(1).leading_zeros(),
            samples: 1,
            format,
            usage: TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST | TextureUsages::RENDER_ATTACHMENT,
        }
    }
    /// Written from the CPU.
    pub fn data(w: u32, h: u32, mips: u32, format: TextureFormat) -> Tex {
        Tex { w, h, layers: 1, mips, samples: 1, format, usage: TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST }
    }
    /// Drawn into, then read.
    pub fn target(w: u32, h: u32, samples: u32, format: TextureFormat) -> Tex {
        Tex { w, h, layers: 1, mips: 1, samples, format, usage: TextureUsages::TEXTURE_BINDING | TextureUsages::RENDER_ATTACHMENT }
    }
}

// --- bind group layout entries

pub fn uniform(binding: u32, vis: ShaderStages) -> BindGroupLayoutEntry {
    BindGroupLayoutEntry {
        binding,
        visibility: vis,
        ty: BindingType::Buffer { ty: BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
        count: None,
    }
}
pub fn storage(binding: u32, vis: ShaderStages) -> BindGroupLayoutEntry {
    BindGroupLayoutEntry {
        binding,
        visibility: vis,
        ty: BindingType::Buffer { ty: BufferBindingType::Storage { read_only: true }, has_dynamic_offset: false, min_binding_size: None },
        count: None,
    }
}
pub fn tex(binding: u32, vis: ShaderStages, dim: TextureViewDimension, filter: bool) -> BindGroupLayoutEntry {
    tex_of(binding, vis, dim, TextureSampleType::Float { filterable: filter }, false)
}
pub fn tex_of(binding: u32, vis: ShaderStages, dim: TextureViewDimension, ty: TextureSampleType, ms: bool) -> BindGroupLayoutEntry {
    BindGroupLayoutEntry {
        binding,
        visibility: vis,
        ty: BindingType::Texture { sample_type: ty, view_dimension: dim, multisampled: ms },
        count: None,
    }
}
pub fn sampler(binding: u32, vis: ShaderStages, ty: SamplerBindingType) -> BindGroupLayoutEntry {
    BindGroupLayoutEntry { binding, visibility: vis, ty: BindingType::Sampler(ty), count: None }
}

/// IEEE half from float, enough for HDR colour.
pub fn half(x: f32) -> u16 {
    let b = x.to_bits();
    let sign = ((b >> 16) & 0x8000) as u16;
    let e = ((b >> 23) & 0xff) as i32 - 127 + 15;
    let m = b & 0x7f_ffff;
    if e >= 31 {
        sign | 0x7bff
    } else if e <= 0 {
        if e < -10 {
            sign
        } else {
            sign | (((m | 0x80_0000) >> (14 - e)) as u16)
        }
    } else {
        sign | ((e as u16) << 10) | (m >> 13) as u16
    }
}

/// Builds pipelines with `make`, compiled side by side.
///
/// wgpu only knows the call that compiles them one after another, which keeps
/// the browser's graphics process busy for seconds on a first visit. So `make`
/// runs twice: first to hear what it wants, then to hand out what the browser
/// made of it. It must ask in the same order.
pub async fn side_by_side<T>(device: &Device, make: impl Fn() -> T) -> T {
    #[cfg(target_arch = "wasm32")]
    if let Some(dev) = device.as_webgpu() {
        let wishes = detour::wishes(dev, || drop(make()));
        if let Some(done) = detour::granted(wishes).await {
            let mut done = done.into_iter();
            let _hand_out = detour::Detour::new(dev, move |_| done.next().unwrap_or_default());
            return make();
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    let _ = device;
    make()
}

/// Answers the device's `createRenderPipeline` ourselves for a while.
#[cfg(target_arch = "wasm32")]
mod detour {
    use js_sys::{Function, Object, Promise, Reflect};
    use std::{cell::RefCell, rc::Rc};
    use wasm_bindgen::prelude::*;
    use wasm_bindgen_futures::JsFuture;

    type Answer = Closure<dyn FnMut(JsValue) -> JsValue>;

    pub struct Detour<'a> {
        dev: &'a JsValue,
        _answer: Answer,
    }
    impl<'a> Detour<'a> {
        pub fn new(dev: &'a JsValue, answer: impl FnMut(JsValue) -> JsValue + 'static) -> Detour<'a> {
            let answer: Answer = Closure::new(answer);
            // An own property hides the method all devices share.
            let _ = Reflect::set(dev, &"createRenderPipeline".into(), answer.as_ref());
            Detour { dev, _answer: answer }
        }
    }
    impl Drop for Detour<'_> {
        fn drop(&mut self) {
            let _ = Reflect::delete_property(self.dev.unchecked_ref::<Object>(), &"createRenderPipeline".into());
        }
    }

    /// Runs `make` and has the browser start on every pipeline it asks for.
    pub fn wishes(dev: &JsValue, make: impl Fn()) -> Vec<Promise> {
        let Some(start) = Reflect::get(dev, &"createRenderPipelineAsync".into()).ok().and_then(|f| f.dyn_into::<Function>().ok()) else {
            return vec![];
        };
        let jobs = Rc::new(RefCell::new(vec![]));
        let (list, device) = (jobs.clone(), dev.clone());
        let _listen = Detour::new(dev, move |wish| {
            if let Ok(job) = start.call1(&device, &wish) {
                list.borrow_mut().push(job.unchecked_into());
            }
            Object::new().into()
        });
        make();
        jobs.take()
    }

    /// The finished pipelines, or nothing if the browser disliked any of them.
    pub async fn granted(jobs: Vec<Promise>) -> Option<Vec<JsValue>> {
        if jobs.is_empty() {
            return None;
        }
        let all = JsFuture::from(Promise::all(&jobs.into_iter().collect::<js_sys::Array>())).await.ok()?;
        Some(js_sys::Array::from(&all).to_vec())
    }
}
