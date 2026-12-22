/* Versioned data graph, with explicit entity prototypes and static function references. Never evaluates saved code. */
G.SoloRunCodec = (() => {
  const omitted = key => key === 'anim' || key === 'visualPrevious' || key.startsWith('visual') || key === '_c8RunAuthority';
  const unsafe = key => ['__proto__','prototype','constructor'].includes(key);
  const types = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array };
  let functions;
  function staticFunctions() {
    if (functions) return functions;
    functions = new Map(); const seen = new Set();
    function walk(value, path, depth) {
      if (!value || !['object','function'].includes(typeof value) || seen.has(value) || depth > 8) return;
      seen.add(value);
      if (typeof value === 'function') { functions.set(value,path); return; }
      for (const [key,prop] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
        if (!unsafe(key) && 'value' in prop) walk(prop.value,[...path,key],depth+1);
      }
    }
    // Static definitions contain altar effects and move definitions; runtime callbacks are intentionally refused.
    for (const name of ['Interact','Moves','Items','Tiles','Stats']) walk(G[name],[name],0);
    return functions;
  }
  function encode(root) {
    const nodes=[], ids=new Map(), refs=staticFunctions();
    function value(v) {
      if (v === undefined) return {u:1};
      if (typeof v === 'number' && !Number.isFinite(v)) return {n:String(v)};
      if (v === null || ['string','number','boolean'].includes(typeof v)) return v;
      if (typeof v === 'function') { if (!refs.has(v)) throw Error('Unsupported run callback'); return {f:refs.get(v)}; }
      if (typeof v !== 'object') throw Error('Unsupported run value');
      if (ids.has(v)) return {r:ids.get(v)};
      const i=nodes.length; if (i>=100000) throw Error('Run snapshot is too large');
      ids.set(v,i); nodes.push(null);
      let node;
      if (v instanceof Map) node={type:'Map',data:[...v].map(([k,x])=>[value(k),value(x)])};
      else if (v instanceof Set) node={type:'Set',data:[...v].map(value)};
      else if (ArrayBuffer.isView(v) && Object.hasOwn(types,v.constructor.name)) node={type:v.constructor.name,data:[...v]};
      else {
        const proto=Object.getPrototypeOf(v);
        const type=Array.isArray(v)?'Array':v instanceof G.Player?'Player':v instanceof G.Enemy?'Enemy':'Object';
        if (type==='Object' && proto!==Object.prototype && proto!==null) throw Error('Unsupported run object');
        const data={};
        for (const key of Object.keys(v)) {
          if (unsafe(key)) throw Error('Invalid run key');
          if (!omitted(key)) data[key]=value(v[key]);
        }
        node={type,data};
        if (v.anim) node.animation={dex:v.anim.dex||v.dex,scale:v.anim.scale||1,shiny:!!v.shiny};
      }
      nodes[i]=node; return {r:i};
    }
    const head=value(root); return {head,nodes};
  }
  function decodeGraph(graph) {
    if (!graph || !Array.isArray(graph.nodes) || graph.nodes.length>100000) throw Error('Invalid run graph');
    const objects=graph.nodes.map(node=>{
      if (!node || !node.data) throw Error('Invalid run node');
      if (Object.hasOwn(types,node.type)) return new types[node.type](node.data);
      switch(node.type) {
        case 'Array': return []; case 'Map': return new Map(); case 'Set': return new Set();
        case 'Player': return Object.create(G.Player.prototype); case 'Enemy': return Object.create(G.Enemy.prototype);
        case 'Object': return {}; default: throw Error('Unknown run node');
      }
    });
    function value(v) {
      if (v===null || typeof v!=='object') return v;
      if (v.u===1) return undefined;
      if (v.n) { if (!['Infinity','-Infinity','NaN'].includes(v.n)) throw Error('Invalid number'); return Number(v.n); }
      if (v.f) {
        if (!Array.isArray(v.f) || !v.f.length || v.f.some(unsafe)) throw Error('Invalid function');
        let fn=G; for (const key of v.f) fn=Object.getOwnPropertyDescriptor(fn,key)?.value;
        if (typeof fn!=='function' || ![...staticFunctions().values()].some(path=>JSON.stringify(path)===JSON.stringify(v.f))) throw Error('Unknown function');
        return fn;
      }
      if (!Number.isSafeInteger(v.r) || v.r<0 || v.r>=objects.length) throw Error('Invalid reference');
      return objects[v.r];
    }
    graph.nodes.forEach((node,i)=>{
      const obj=objects[i];
      if (Object.hasOwn(types,node.type)) return;
      if (node.type==='Map') for (const [k,v] of node.data) obj.set(value(k),value(v));
      else if (node.type==='Set') for (const v of node.data) obj.add(value(v));
      else for (const [k,v] of Object.entries(node.data)) { if (unsafe(k) || omitted(k)) throw Error('Invalid run key'); obj[k]=value(v); }
    });
    const hydrated=[];
    try {
      graph.nodes.forEach((node,i)=>{
        const obj=objects[i];
        if (node.type==='Player') {
          if (!G.DEX_BY[obj.dex]) throw Error('Unknown saved partner');
          const fresh=new G.Player(G.DEX_BY[obj.dex],{},obj.shiny,{critical:true});
          if(node.animation) {fresh.anim.dispose();fresh.anim=fresh.makeVisualAnimator(node.animation.dex,node.animation.scale,node.animation.shiny);}
          Object.assign(obj,{...fresh,...obj}); obj.visualDisposed=false; hydrated.push(obj);
        } else if (node.type==='Enemy') {
          if (!G.DEX_BY[obj.dex]) throw Error('Unknown saved enemy');
          const fresh=new G.Enemy(obj.def,obj.x,obj.y,obj.sc,obj.boss);
          if(node.animation) {fresh.closeVisuals();fresh.createVisuals(node.animation.dex,node.animation.scale,node.animation.shiny);}
          Object.assign(obj,{...fresh,...obj}); obj.visualProbeRecords=new Set(); hydrated.push(obj);
        } else if (node.animation) {
          const a=node.animation;
          obj.anim=new G.Sprites.Animator(a.dex,a.scale,a.shiny,G.Sprites.createScope()); hydrated.push(obj);
        }
      });
      return value(graph.head);
    } catch(error) { for(const obj of hydrated) { if(obj.disposeVisuals)obj.disposeVisuals(); else obj.anim?.dispose(); } throw error; }
  }
  async function pack(graph) {
    if(graph.encoding)return graph;
    const data=new Uint8Array(await new Response(new Blob([JSON.stringify(graph)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    let text='';for(let i=0;i<data.length;i+=8192)text+=String.fromCharCode(...data.subarray(i,i+8192));
    return {encoding:'gzip-base64',data:btoa(text)};
  }
  async function decode(graph) {
    if(graph?.encoding) {
      if(graph.encoding!=='gzip-base64'||typeof graph.data!=='string'||graph.data.length>1024*1024)throw Error('Invalid compressed run');
      const bytes=Uint8Array.from(atob(graph.data),c=>c.charCodeAt(0));
      const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
      const chunks=[];let size=0;
      while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>32*1024*1024){await reader.cancel();throw Error('Expanded run is too large');}chunks.push(value);}
      graph=JSON.parse(await new Blob(chunks).text());
    }
    return decodeGraph(graph);
  }
  return {encode,pack,decode};
})();
