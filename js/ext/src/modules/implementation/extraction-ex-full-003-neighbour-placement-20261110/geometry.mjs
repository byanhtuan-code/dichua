// Per-initialization position resolver; original server geometry/data remain read-only.
import * as Base from '../ex-full-001-geometry-20261109/geometry.mjs';
export * from '../ex-full-001-geometry-20261109/geometry.mjs';
export const originalChestFor=Base.chestFor;
export function createResolver(){let placed=new Map(),closed=false;
 function commitPlacement(rows){if(closed)throw Error('PLACEMENT_RESOLVER_CLOSED');const next=new Map();for(const r of rows){if(next.has(r.boxId)||!Number.isFinite(r.feet.x)||!Number.isFinite(r.feet.y))throw Error('INVALID_PLACEMENT');next.set(r.boxId,r);}placed=next;}
 function chestFor(box,options={}){
  if(closed)throw Error('PLACEMENT_RESOLVER_CLOSED');const base=Base.chestFor(box,options),p=placed.get(box.id);if(!p)return base;
  if(p.server.x!==box.x||p.server.y!==box.y)throw Error('STALE_PLACEMENT');
  const dx=p.feet.x-base.feet.x,dy=p.feet.y-base.feet.y;
  return Object.freeze({...base,feet:p.feet,tile:p.tile,sortY:p.feet.y,sprite:Object.freeze({...base.sprite,x:base.sprite.x+dx,y:base.sprite.y+dy}),placement:p.diagnostic});
 }
 function geometryFor(runId,boxes=[],options={}){
  const original=Base.geometryFor(runId,boxes,options),objects=boxes.map(b=>chestFor(b,{requiredHoldMs:typeof options.requiredHoldMsFor==='function'?options.requiredHoldMsFor(b.id):undefined}));
  const selected=options.chestBoxId?objects.find(c=>c.boxId===options.chestBoxId):null;
  return Object.freeze({...original,objects:Object.freeze(objects),chest:selected?Object.freeze({boxId:selected.boxId,...selected.feet,radius:selected.reach,requiredHoldMs:selected.requiredHoldMs}):null});
 }
 return Object.freeze({...Base,originalChestFor:Base.chestFor,commitPlacement,chestFor,geometryFor,dispose(){closed=true;placed.clear();}});
}
// One-run gate adapter. Mega7 must create its own resolver per native admission/session.
const gateResolver=createResolver();
export const commitPlacement=rows=>gateResolver.commitPlacement(rows);
export const chestFor=(...args)=>gateResolver.chestFor(...args);
export const geometryFor=(...args)=>gateResolver.geometryFor(...args);
