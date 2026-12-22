// Read-only neighbour-cell selection. No terrain/props/liquid/cache writes.
import {DEFAULT_MARGIN_TILES} from '../ex-full-001-map-fit-20261109/map-fit.mjs';
export const enabled=false,registered=false,nativeReady=false;
export function plan({enabled=false,geometry,boxes,world,seed,marginTiles=DEFAULT_MARGIN_TILES}={}){
 if(enabled!==true)return null;
 if(!Array.isArray(boxes)||typeof geometry?.originalChestFor!=='function'||typeof geometry.commitPlacement!=='function'||typeof world?.extractionPlacementTile!=='function')throw Error('PLACEMENT_PORTS');
 const ts=geometry.PINS.nativeTiles.tilePx,b=geometry.VALLEY.bounds,bounds={x0:Math.floor(b.left/ts)-marginTiles,y0:Math.floor(b.top/ts)-marginTiles,x1:Math.ceil(b.right/ts)+marginTiles,y1:Math.ceil(b.bottom/ts)+marginTiles};
 const key=(x,y)=>x+','+y,inside=(x,y)=>x>=bounds.x0&&x<=bounds.x1&&y>=bounds.y0&&y<=bounds.y1;
 const root={tx:Math.floor(geometry.EVAC.x/ts),ty:Math.floor(geometry.EVAC.y/ts)},reachable=new Set(),queue=[root];
 if(!world.walkable(root.tx,root.ty))throw Error('EVAC_BLOCKED');reachable.add(key(root.tx,root.ty));
 for(let i=0;i<queue.length;i++){const t=queue[i];for(const [dx,dy]of [[1,0],[-1,0],[0,1],[0,-1]]){const x=t.tx+dx,y=t.ty+dy,k=key(x,y);if(!inside(x,y)||reachable.has(k)||!world.walkable(x,y))continue;reachable.add(k);queue.push({tx:x,ty:y});}}
 const used=new Set(),rows=[];for(const box of boxes){const c=geometry.originalChestFor(box);let candidates=[];
  for(let ty=bounds.y0;ty<=bounds.y1;ty++)for(let tx=bounds.x0;tx<=bounds.x1;tx++){if(tx===root.tx&&ty===root.ty||tx*ts<b.left||tx*ts>=b.right||ty*ts<b.top||ty*ts>=b.bottom)continue;const p=world.extractionPlacementTile(tx,ty);if(!reachable.has(key(tx,ty))||!p.walkable||p.terrainKind!=='floor')continue;
   const dx=tx-c.tile.tx,dy=ty-c.tile.ty,feet={x:c.feet.x+dx*ts,y:c.feet.y+dy*ts};if(used.has(key(tx,ty)))continue;candidates.push({tx,ty,dx,dy,feet});}
  candidates.sort((a,b)=>a.dx*a.dx+a.dy*a.dy-b.dx*b.dx-b.dy*b.dy||a.ty-b.ty||a.tx-b.tx);
  if(!candidates.length)throw Error('NO_WALKABLE_NEIGHBOUR:'+box.id);const chosen=candidates[0];used.add(key(chosen.tx,chosen.ty));
  rows.push(Object.freeze({boxId:box.id,server:c.server,feet:Object.freeze(chosen.feet),tile:Object.freeze({tx:chosen.tx,ty:chosen.ty}),diagnostic:Object.freeze({from:c.feet,dxTiles:chosen.dx,dyTiles:chosen.dy})}));
 }
 let committed=false;const chests=Object.freeze(rows);return Object.freeze({enabled:true,seed,tiles:Object.freeze([]),chests,commit(){if(committed)throw Error('PLACEMENT_ALREADY_COMMITTED');geometry.commitPlacement(chests);committed=true;},nativeReady:false});
}
