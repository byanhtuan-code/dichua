/* Camera view and world-to-screen transforms. VIEW_W keeps the visible world width consistent across screen sizes.
 * 1.15a view zoom: the viewZoom setting (100/115/130 %) shows that much more world; scale is divided by it and the
 * visible area (w, h, left, top, sees, outerRadius) grows with it. Game mechanics (spawn ring and density, straggler
 * relocation, projectile lifetime, the screen bomb) read the base 100 % area instead (MECHANICS_W, MECHANICS_H, baseLeft, baseTop,
 * baseSees, baseOuterRadius), so encounter geometry is independent of aspect ratio and zoom. bw/bh remain responsive presentation dimensions. */
G.Camera = {
  x: 0, y: 0,
  scale: 1,
  VIEW_W: 768,              // Twenty percent wider than the original 640-unit view.
  // Canonical mechanics only under the Mega80 gameplay contract; OFF retains the exact responsive base dimensions.
  get MECHANICS_W() { return G.MEGA_FLAGS?.mega80C145 === true ? 768 : this.bw; }, get MECHANICS_H() { return G.MEGA_FLAGS?.mega80C145 === true ? 432 : this.bh; },
  shake: 0,
  _sx: 0, _sy: 0,

  /* B33: how much of a kick reaches the camera. Off is the owner's default, low is a third of the old shake,
     normal is the previous full shake, and reduced motion always wins. */
  shakeScale() {
    if (G.Settings.get('reduceMotion')) return 0;
    const level = G.Settings.get('shake');
    return level === 'low' ? 0.35 : level === 'normal' ? 1 : 0;
  },

  /* Recalculate scale for the current canvas dimensions. */
  dpr: 1,

  // Very wide landscape phones also retain a minimum world height
  // instead of displaying a narrow horizontal strip.
  MIN_VIEW_H: 420,

  // View zoom: current factor, its target and the eased transition (ZOOM_T seconds).
  zoom: 1, zoomTo: 1, _zoomFrom: 1, _zoomT: 0, ZOOM_T: 0.15,
  cssW: 0, cssH: 0, baseScale: 1, bw: 0, bh: 0,

  resize(cssW, cssH, dpr = 1) {
    this.dpr = dpr;
    this.cssW = cssW; this.cssH = cssH;
    this.baseScale = Math.min(cssW / this.VIEW_W, cssH / this.MIN_VIEW_H);
    this.bw = cssW / this.baseScale;
    this.bh = cssH / this.baseScale;
    this._applyZoom();
  },

  /* Visible scale and area for the current zoom. At zoom 1 these are exactly the base values. */
  _applyZoom() {
    this.scale = this.zoom === 1 ? this.baseScale : this.baseScale / this.zoom;
    this.w = this.cssW / this.scale;
    this.h = this.cssH / this.scale;
  },

  /* Set the view zoom factor (1, 1.15, 1.3). Eased over ZOOM_T unless instant. */
  setZoom(z, instant = false) {
    if (!(z > 0)) z = 1;
    this.zoomTo = z;
    if (instant || z === this.zoom) { this.zoom = z; this._zoomT = 0; this._applyZoom(); return; }
    this._zoomFrom = this.zoom; this._zoomT = this.ZOOM_T;
  },

  /* Advance the zoom transition; ends exactly on the target. */
  stepZoom(dt) {
    if (this._zoomT <= 0) return;
    this._zoomT = Math.max(0, this._zoomT - dt);
    const k = 1 - this._zoomT / this.ZOOM_T, e = k * k * (3 - 2 * k);
    this.zoom = this._zoomT > 0 ? this._zoomFrom + (this.zoomTo - this._zoomFrom) * e : this.zoomTo;
    this._applyZoom();
  },

  follow(tx, ty, dt) {
    this.stepZoom(dt);
    this.x = G.U.damp(this.x, tx, 9, dt);
    this.y = G.U.damp(this.y, ty, 9, dt);
    if (this.shakeScale() === 0) this.shake = 0;
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.4);
      const a = this.shake * 7;
      this._sx = G.U.fxRand(-a, a);
      this._sy = G.U.fxRand(-a, a);
    } else { this._sx = this._sy = 0; }
  },

  kick(amount) {
    const scale = this.shakeScale();
    if (scale === 0) { this.shake = this._sx = this._sy = 0; return; }
    if (G.Settings.get('calm')) amount *= 0.25;      // Reduced camera shake.
    this.shake = Math.min(1.2, this.shake + amount * scale);
  },

  /* Apply the camera transform to a drawing context. */
  apply(ctx) {
    // Round to physical screen pixels to prevent one-pixel chunk seams
    // and sprite shimmer during movement.
    const k = this.scale * this.dpr;
    ctx.translate(Math.round((-this.left() + this._sx) * k) / k,
                  Math.round((-this.top() + this._sy) * k) / k);
  },

  left() { return this.x - this.w / 2; },
  top() { return this.y - this.h / 2; },

  /* Check whether a point is within the camera view, including padding. Drawing and presentation only. */
  sees(x, y, pad = 60) {
    return x > this.left() - pad && x < this.left() + this.w + pad &&
           y > this.top() - pad && y < this.top() + this.h + pad;
  },

  /* Radius enclosing the visible view. Drawing and presentation only. */
  outerRadius() { return Math.hypot(this.w, this.h) / 2 + 40; },

  // Base 100 % area for game mechanics: independent of the view zoom.

  baseLeft() { return this.x - this.MECHANICS_W / 2; },
  baseTop() { return this.y - this.MECHANICS_H / 2; },

  /* Whether a point is within the base 100 % view, including padding. */
  baseSees(x, y, pad = 60) {
    return x > this.baseLeft() - pad && x < this.baseLeft() + this.MECHANICS_W + pad &&
           y > this.baseTop() - pad && y < this.baseTop() + this.MECHANICS_H + pad;
  },

  /* Radius enclosing the base 100 % view, used to place spawns and relocate stragglers. */
  baseOuterRadius() { return Math.hypot(this.MECHANICS_W, this.MECHANICS_H) / 2 + 40; }
};
