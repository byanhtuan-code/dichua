/* Per-player distance fields guide grounded enemies around obstacles. Eight-neighbor searches avoid corner cutting. Walls, solid props and dangerous liquids block routes; water remains traversable. The 1408-unit field radius covers enemies retained by the manager's existing 1400-unit limit. Fields refresh every 0.35 seconds. */
G.Path = (() => {
  const R = 44, N = R * 2 + 1, EVERY = 0.35;
  const UNSEEN = 0x7fff;
  const fields = new Map();          // Player mapped to field origin, distances and refresh time.
  const queue = new Int32Array(N * N);
  const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  let timer = 0;
  let epoch = 0;
  let lastDt = 1/60;
  const pendingSearches = [];
  let arenaIdentity, regionIdentity, liquidIdentity;

  function build(pl) {
    const TS = G.World.TS;
    const px = Math.floor(pl.x / TS), py = Math.floor(pl.y / TS);
    const ox = px - R, oy = py - R;
    let f = fields.get(pl);
    if (!f) { f = { dist: new Int16Array(N * N) }; fields.set(pl, f); }
    f.ox = ox; f.oy = oy;
    const dist = f.dist;
    dist.fill(UNSEEN);
    // Query each area's traversable cells once per rebuild.
    const open = f.open || (f.open = new Uint8Array(N * N));
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) open[j * N + i] = G.World.walkable(ox + i, oy + j) ? 1 : 0;

    const start = R * N + R;
    open[start] = 1;                 // Always include the player's own cell.
    dist[start] = 0;
    let head = 0, tail = 0;
    queue[tail++] = start;
    while (head < tail) {
      const c = queue[head++];
      const cx = c % N, cy = (c / N) | 0, d = dist[c] + 1;
      for (let k = 0; k < 8; k++) {
        const nx = cx + D8[k][0], ny = cy + D8[k][1];
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const n = ny * N + nx;
        if (!open[n] || dist[n] !== UNSEEN) continue;
        // Diagonal movement requires both adjacent orthogonal cells to be free.
        if (k >= 4 && (!open[cy * N + nx] || !open[ny * N + cx])) continue;
        dist[n] = d;
        queue[tail++] = n;
      }
    }
  }

  /* Rebuild fields for living players on the host or in solo play. */
  function update(dt, players) {
    if(dt>0)lastDt=dt;
    if(arenaIdentity!==G.World.arena||regionIdentity!==G.World.region||liquidIdentity!==G.World.liquidKind()){
      clear();arenaIdentity=G.World.arena;regionIdentity=G.World.region;liquidIdentity=G.World.liquidKind();
    }
    timer -= dt;
    if (timer <= 0) {
      timer = EVERY;
      for (const p of [...fields.keys()]) if (!players.includes(p)) fields.delete(p);
      for (const p of players) if (!p.dead) build(p);
    }
    // Round-robin frontiers share 256 node expansions across the whole frame.
    let budget=256;
    while(budget>=64&&pendingSearches.length){
      const search=pendingSearches.shift(),e=search.enemy;
      if(e.pathSearch!==search||e.dead||!validSearch(search,e,search.player,search.field)){if(e.pathSearch===search)e.pathSearch=null;continue;}
      const result=search.iterator.next();budget-=64;
      if(result.done)search.result=result.value;else pendingSearches.push(search);
    }
  }

  /* Return obstacle-avoiding steering, limiting only the final waypoint step, or null for direct movement. */
  function dirFor(e, pl) {
    const f = fields.get(pl);
    if (!f) return null;
    const TS = G.World.TS;
    const tx = Math.floor(e.x / TS) - f.ox, ty = Math.floor(e.y / TS) - f.oy;
    if (tx < 0 || ty < 0 || tx >= N || ty >= N) return null;
    const here = f.dist[ty * N + tx];
    if (here <= 1) return null;   // Use direct movement at contact range.
    const local = e.pathLocal;
    if (local && local.epoch === epoch && Math.hypot(pl.x-local.targetX,pl.y-local.targetY)<TS/2 && (G.SimClock?.nowMs()??performance.now())<local.until) {
      while(local.points.length&&Math.hypot(e.x-local.points[0][0],e.y-local.points[0][1])<0.01)local.points.shift();
      // Shared waypoints need not be occupied exactly when another body pushes
      // this enemy aside; advance only if the next segment is already clear.
      while(local.points.length>1&&Math.hypot(e.x-local.points[0][0],e.y-local.points[0][1])<2&&clearLine(f,e.x,e.y,local.points[1][0],local.points[1][1],e.r))local.points.shift();
      // Separation can push the body away from the route's original segment.
      if(local.points.length&&clearLine(f,e.x,e.y,local.points[0][0],local.points[0][1],e.r))return directionTo(e,local.points[0][0],local.points[0][1]);
    }
    e.pathLocal = null;
    // Prefer a clear direct segment for more natural movement.
    // Throttle each enemy's expensive direct-visibility check to0.2seconds.
    const now = (G.SimClock?.nowMs()??performance.now());
    if (!e.losAt || now - e.losAt > 200) { e.losAt = now; e.los = clearLine(f, e.x, e.y, pl.x, pl.y, e.r); }
    if (e.los) return null;
    // Choose the neighboring field cell with fewer steps, without cutting corners.
    let bx = tx, by = ty, best = here;
    for (let k = 0; k < 8; k++) {
      const x = tx + D8[k][0], y = ty + D8[k][1];
      if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const v = f.dist[y * N + x];
      if (v >= best) continue;
      if (k >= 4 && (!f.open[ty * N + x] || !f.open[y * N + tx])) continue;
      const gx = (f.ox + x + 0.5) * TS, gy = (f.oy + y + 0.5) * TS;
      if (!clearLine(f, e.x, e.y, gx, gy, e.r)) continue;
      best = v; bx = x; by = y;
    }
    if (bx === tx && by === ty) {
      let points = [];
      if(!e.pathSearch){const short=localRoute(f,e,here);let result=short.next();while(!result.done)result=short.next();points=result.value;}
      if(!points.length)points=advanceDetour(f,e,here,pl);
      if(points.length){
        let length=0,x=e.x,y=e.y;for(const point of points){length+=Math.hypot(point[0]-x,point[1]-y);[x,y]=point;}
        // Keep a valid detour long enough to finish, including water slowing.
        const lifetime=Math.max(1800,length/Math.max(1,e.spd)*3000+500);
        e.pathLocal={points,targetX:pl.x,targetY:pl.y,epoch,until:(G.SimClock?.nowMs()??performance.now())+lifetime};return directionTo(e,points[0][0],points[0][1]);
      }
      return null;
    }
    const gx = (f.ox + bx + 0.5) * TS, gy = (f.oy + by + 0.5) * TS;
    return directionTo(e,gx,gy);
  }

  // Fine searches retain their frontier between frames instead of blocking
  // one update for a whole narrow passage. All enemies share a fixed work cap.
  function validSearch(search,e,pl,f){return search.epoch===epoch&&search.ox===f.ox&&search.oy===f.oy&&Math.hypot(pl.x-search.px,pl.y-search.py)<16&&Math.hypot(e.x-search.x,e.y-search.y)<=64;}
  function advanceDetour(f,e,here,pl) {
    let search=e.pathSearch;
    if(search&&!validSearch(search,e,pl,f))search=e.pathSearch=null;
    if(!search){
      if(e.pathRetryAt>(G.SimClock?.nowMs()??performance.now()))return [];
      const origin={x:e.x,y:e.y,r:e.r};
      function* explore(){
        let points=yield*localRoute(f,origin,here,1,64);if(points.length)return points;
        points=yield*localRoute(f,origin,here,G.World.TS/2,32);if(points.length)return points;
        return origin.r>G.World.TS?yield*localRoute(f,origin,here,1,192):[];
      }
      search=e.pathSearch={iterator:explore(),epoch,ox:f.ox,oy:f.oy,px:pl.x,py:pl.y,x:e.x,y:e.y,enemy:e,player:pl,field:f};
      pendingSearches.push(search);
    }
    if(!search.result)return [];
    e.pathSearch=null;
    if(!search.result.length){e.pathRetryAt=(G.SimClock?.nowMs()??performance.now())+350;return [];}
    // The enemy can move while searching. Join only a currently clear segment.
    for(let i=search.result.length-1;i>=0;i--)if(clearLine(f,e.x,e.y,search.result[i][0],search.result[i][1],e.r))return search.result.slice(i);
    return [];
  }

  // Finish the waypoint instead of overshooting or discarding a cell boundary.
  function directionTo(e,x,y) {
    const dx=x-e.x,dy=y-e.y,d=Math.hypot(dx,dy);
    if(d<1e-6)return[0,0];
    const k=Math.min(1,d/Math.max(1e-6,e.spd*lastDt));return[dx/d*k,dy/d*k];
  }

  // A bounded half-tile search bridges body-clear routes missed by tile centers.
  // It runs only when none of the descending field edges fits this enemy.
  function* localRoute(f,e,here,step=G.World.TS/2,R=8) {
    const S=R*2+1,ox=Math.round(e.x/step)-R,oy=Math.round(e.y/step)-R;
    const parents=new Int32Array(S*S).fill(-2),queue=new Int32Array(S*S);
    let head=0,tail=0;
    const point=i=>[(ox+i%S)*step,(oy+Math.floor(i/S))*step];
    const seeds=[];for(let y=R-1;y<=R+1;y++)for(let x=R-1;x<=R+1;x++){
      const i=y*S+x,[px,py]=point(i);if(Math.hypot(px-e.x,py-e.y)>=0.01&&clearLine(f,e.x,e.y,px,py,e.r))seeds.push(i);
    }
    seeds.sort((a,b)=>{const[ax,ay]=point(a),[bx,by]=point(b);return Math.hypot(ax-e.x,ay-e.y)-Math.hypot(bx-e.x,by-e.y);});
    for(const i of seeds){parents[i]=-1;queue[tail++]=i;}
    while(head<tail){
      if(head>0&&head%64===0)yield;
      const i=queue[head++],[px,py]=point(i),fx=Math.floor(px/G.World.TS)-f.ox,fy=Math.floor(py/G.World.TS)-f.oy;
      if(fx>=0&&fy>=0&&fx<N&&fy<N&&f.dist[fy*N+fx]<here){
        const route=[];for(let at=i;at>=0;at=parents[at])route.push(point(at));route.reverse();
        const compact=[];for(const p of route){while(compact.length>=2){const a=compact[compact.length-2],b=compact[compact.length-1];if(Math.abs((b[0]-a[0])*(p[1]-b[1])-(b[1]-a[1])*(p[0]-b[0]))>1e-6)break;compact.pop();}compact.push(p);}return compact;
      }
      const x=i%S,y=Math.floor(i/S);
      for(const[dx,dy]of D8){const nx=x+dx,ny=y+dy;if(nx<0||ny<0||nx>=S||ny>=S)continue;const next=ny*S+nx;if(parents[next]!==-2)continue;const[qx,qy]=point(next);if(!clearLine(f,px,py,qx,qy,e.r))continue;parents[next]=i;queue[tail++]=next;}
    }
    return [];
  }

  /* Whether a body of radius r fits along the segment from ax,ay to bx,by. */
  function clearLine(f, ax, ay, bx, by, r) {
    const TS = G.World.TS;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-6) return !G.World.collide({x:ax,y:ay,r:Math.max(0,r-0.01)});
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    const steps = Math.ceil(len / Math.max(3, Math.min(r * 0.5, TS * 0.2)));
    for (let i = 0; i <= steps; i++) {
      const d = len * i / steps;
      const cx = ax + ux * d, cy = ay + uy * d;
      // Use the same circular body and solid props as actual movement, rather
      // than treating every occupied tile as a full square obstacle.
      const body = { x: cx, y: cy, r: Math.max(0,r-0.01) };
      // A collision may have zero net correction when two obstacles oppose
      // each other, so the collision flag is essential here.
      if (G.World.collide(body)) return false;
      if (G.World.isLiquid(cx, cy) && G.World.liquidEffect().dmg) return false;
    }
    return true;
  }

  function clear() { fields.clear(); pendingSearches.length=0; timer = 0; epoch++; }

  return { update, dirFor, clear };
})();
