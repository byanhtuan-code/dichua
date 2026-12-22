/* Mega 428 bounce effect, procedural recipe (own implementation from the decoded recipe, reports/mega-craft-mf428-20261115/RECIPE.md).
 * World units relative to the caster feet; caller applies the camera scale. Deterministic. T = seconds since cast.
 * cfg.hops = [{t0, gx, gy, R, last, sx, sy}] landing points. The airborne caster copy needs the live sprite and is not drawn here. */
(() => {
  'use strict';
  const P = ['#4a0a2e', '#c8307a', '#ff6bb0', '#ffb0d8', '#ffffff'];
  const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const hsh = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const out3 = u => 1 - Math.pow(1 - clamp(u), 3);
  let g;
  const A = a => { g.globalAlpha = clamp(a); };
  const rect = (x, y, w, h, c, a = 1) => { A(a); g.fillStyle = c; g.fillRect(Math.round(x - w / 2), Math.round(y - h / 2), w, h); };
  const disc = (x, y, r, c, sq = 0.62, a = 1) => { A(a); g.fillStyle = c; const ry = r * sq; for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const k = (dy + 1) / ry, w = Math.round(r * Math.sqrt(Math.max(0, 1 - k * k))); g.fillRect(Math.round(x) - w, Math.round(y + dy), w * 2, 2); } };
  const ring = (x, y, r, c, s = 3, a = 1, rot = 0, hide3 = false) => { const n = Math.max(16, Math.round(TAU * r * 1.62 / 2 / (0.8 * s))); for (let q = 0; q < n; q++) { if (hide3 && Math.floor(q / n * 24) % 3 === 0) continue; const an = q / n * TAU + rot; rect(x + Math.cos(an) * r, y + Math.sin(an) * r * 0.62, s, s, typeof c === 'function' ? c(q) : c, a); } };
  function hop(T, h, cfg) {
    const t = T - h.t0; if (t < -0.001) return;
    const R = h.R, gx0 = h.sx, gy0 = h.sy, TX = h.gx, TY = h.gy, zMax = h.t0 === 0 ? 190 : 120;
    // ground position and height by phase
    let gx = TX, gy = TY, z = 0;
    if (t >= 0.28 && t < 0.84) {
      if (t < 0.60) { const u = (t - 0.28) / 0.32; gx = gx0 + (TX - gx0) * 0.8 * u; gy = gy0 + (TY - gy0) * 0.8 * u; z = zMax * out3(u); }
      else if (t < 0.72) { const u = (t - 0.60) / 0.12, k = Math.min(1, 1.6 * u); gx = gx0 + (TX - gx0) * (0.8 + 0.2 * k); gy = gy0 + (TY - gy0) * (0.8 + 0.2 * k); z = zMax + Math.sin(Math.PI * u) * 6; }
      else { const u = (t - 0.72) / 0.12; z = zMax * (1 - u * u); }
    }
    const v = t - 0.84;
    if (v >= 0 && v < 0.8) {
      const fade = 1 - clamp((v - 0.4) / 0.4);
      const FK = cfg.fillK === undefined ? 1 : cfg.fillK; disc(TX, TY, 0.5 * R, P[0], 0.62, 0.35 * fade * FK);
      for (let i = 0; i < (cfg.one ? 1 : 3); i++) { const w = v - 0.06 * i; if (w < 0 || w > 0.45) continue; const u = w / 0.45, rr = (8 + 1.1 * R * out3(u)) * (cfg.ringK || 1), a = (1 - u * u) * fade; if (!cfg.single) ring(TX, TY, rr + 2, P[1], 4, a); ring(TX, TY, rr, i === 0 ? P[4] : P[3], 3, a); }
      if (v < 0.12) { disc(TX, TY, 0.8 * R, P[2], 0.62, (1 - v / 0.12) * FK); disc(TX, TY, 0.45 * R, P[4], 0.62, (1 - v / 0.12) * FK); }
      if (v < 0.45 && !cfg.one) { const u = v / 0.45, d = 10 + 0.95 * R * out3(u);   // v7: cfg.one also drops this six-spoke dotted star (it sat outside the smaller single ring and read as a second ring)
       for (let k = 0; k < 6; k++) { const dir = 0.3 + k * Math.PI / 3; for (let j = -4; j <= 4; j++) { const an = dir + j * 0.09, dd = d - 1.6 * Math.abs(j); rect(TX + Math.cos(an) * dd, TY + Math.sin(an) * dd * 0.62, j ? 3 : 4, j ? 3 : 4, j ? P[2] : P[4], 1 - u); } } }
      if (v < 0.5) for (let i = 0; i < 16; i++) { const lf = v / 0.5, dr = Math.pow(0.9, 60 * v), vx = (hsh(i, 1) * 2 - 1) * 160, vy = -(40 + 120 * hsh(i, 2)), px = TX + (hsh(i, 3) * 16 - 8) + vx * v * dr * 0.55, py = TY - hsh(i, 4) * 8 + vy * v * dr * 0.55; rect(Math.round(px / 2) * 2, Math.round(py / 2) * 2, 2, 2, i % 2 ? P[4] : P[3], lf < 0.34 ? 1 : lf < 0.67 ? 0.66 : 0.33); }
      if (h.last && v < 0.5) { const u = v / 0.5; for (let q = -2; q <= 2; q++) { const ht = (1 - u) * 110; rect(TX + q * 0.35 * R, TY - ht / 2, 6, ht, Math.abs(q) % 2 ? P[3] : P[2], 0.5 * (1 - u)); } }
    }
    if (t >= 0.28 && t < 0.84) {
      disc(gx, gy + 1, clamp(12 - 0.05 * z, 4, 12), '#000000', 0.5, 0.35);
      const u = clamp((t - 0.28) / 0.56);
      disc(TX, TY, 0.6 * R * u + 4, P[1], 0.62, (0.15 + 0.3 * u) * (cfg.fillK === undefined ? 1 : cfg.fillK));
      ring(TX, TY, R * (1.2 - 0.2 * u), q => q % 2 ? P[3] : P[2], 3, 0.5 + 0.4 * u, t * TAU * 16 / 24 / 1, true);
    }
  }
  function drawFrame(ctx, T, cfg) {
    g = ctx; g.imageSmoothingEnabled = false; g.save();
    if (T < 0.38) { const f = 1 - clamp((T - 0.28) / 0.1);
      for (let i = 0; i < 6; i++) { const an = i * Math.PI / 3 + 8 * T, px = Math.cos(an) * 16, py = -20 + Math.sin(an) * 8; rect(px - 1, py - 1, 3, 3, P[3], f); rect(px + 1, py - 3, 1, 1, P[4], f); rect(px + 1, py + 3, 1, 1, P[4], f); }
      for (let i = 0; i < 11; i++) { const t0 = hsh(i, 5) * 0.3; if (T < t0) continue; const a = T - t0; if (a > 0.4) continue; rect(Math.round(((hsh(i, 6) * 28 - 14) + (hsh(i, 7) * 40 - 20) * a) / 2) * 2, -(4 + hsh(i, 8) * 26) - (20 + 40 * hsh(i, 9)) * a, 2, 2, P[3], 1 - a / 0.4); } }
    for (const h of cfg.hops) hop(T, h, cfg);
    g.restore();
  }
  (typeof window !== 'undefined' ? window : globalThis).Recipe428 = { drawFrame };
})();
/* Live hop controller for the craft recipe above. No collision or player position is changed. */
G.MegaBounce428 = (() => {
  const alive=e=>e&&!e.dead&&!e.remote&&Number.isFinite(e.x)&&Number.isFinite(e.y);
  const clamp=u=>Math.max(0,Math.min(1,u));
  function create(player,enemies,onLand,firstTarget) {
    const s={time:0,hops:[],done:false};
    let from={x:player.x,y:player.y}, last=null, exhausted=false;
    function begin(i) {
      const candidates=enemies.filter(e=>alive(e)&&Math.hypot(e.x-from.x,e.y-from.y)<=240);
      candidates.sort((a,b)=>candidates.filter(e=>Math.hypot(e.x-b.x,e.y-b.y)<50).length-candidates.filter(e=>Math.hypot(e.x-a.x,e.y-a.y)<50).length);
      const target=i===0&&candidates.includes(firstTarget)?firstTarget:candidates.find(e=>e!==last)||candidates[0];if(!target)return null;
      const h={t0:i*0.94,sx:from.x,sy:from.y,gx:target.x,gy:target.y,target,R:i===3?66.8:49.5,last:i===3,locked:false};
      s.hops.push(h);last=target;return h;
    }
    begin(0);
    s.step=dt=>{
      if(!Number.isFinite(dt)||dt<0||s.done)return;
      s.time+=dt;
      for(let i=0;i<4;i++){
        let h=s.hops[i];if(!h){if(exhausted||s.time+1e-9<i*0.94)break;h=begin(i);if(!h){exhausted=true;break;}}
        const age=s.time-h.t0;
        if(!h.locked&&alive(h.target)){h.gx=h.target.x;h.gy=h.target.y;}
        if(age+1e-9>=0.72)h.locked=true;
        if(age+1e-9>=0.84){from={x:h.gx,y:h.gy};if(!h.landed){h.landed=true;onLand?.(h);}}
      }
      const lastHop=s.hops[s.hops.length-1];s.done=!lastHop||s.time>=lastHop.t0+1.74&&(s.hops.length===4||exhausted);
    };
    s.pose=()=>{
      const h=[...s.hops].reverse().find(h=>s.time>=h.t0);if(!h)return null;
      const t=s.time-h.t0,zMax=h.t0===0?190:120;
      if(t<0.28)return {x:h.sx,y:h.sy,z:h.t0===0?0:Math.sin(Math.PI*t/0.28)*10};
      if(t<0.6){const u=clamp((t-0.28)/0.32);return{x:h.sx+(h.gx-h.sx)*0.8*u,y:h.sy+(h.gy-h.sy)*0.8*u,z:zMax*(1-(1-u)**3)};}
      if(t<0.72){const u=clamp((t-0.6)/0.12),k=0.8+0.2*Math.min(1,1.6*u);return{x:h.sx+(h.gx-h.sx)*k,y:h.sy+(h.gy-h.sy)*k,z:zMax+Math.sin(Math.PI*u)*6};}
      if(t<0.84)return{x:h.gx,y:h.gy,z:zMax*(1-clamp((t-0.72)/0.12)**2)};
      return{x:h.gx,y:h.gy,z:0};
    };
    return s;
  }
  return Object.freeze({create});
})();
