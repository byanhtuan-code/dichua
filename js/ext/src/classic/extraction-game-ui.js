const globalThis = Object.create(self, { G: { value: G } }); // S1b: the bundle keeps G private; these scripts read it as globalThis.G
(function(root,factory){'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.G.ExtractionGameUI=api;})(globalThis,function(){
 'use strict';let serial=0;
 const ROUTES=Object.freeze(['hub','preparation','result','market']);
 function mount(options={}){
  // OFF must short-circuit before DOM, model, provider or account access.
  if(options.enabled!==true)return Object.freeze({enabled:false,nativeReady:false,dispose(){},close(){},navigate:()=>false,refresh:async()=>false,settled:async()=>false,snapshot:()=>Object.freeze({enabled:false,nativeReady:false,disposed:false,route:null})});
  const {G,host,ports={},opener,onClose,creditsURL='CREDITS.md'}=options;
  if(!host?.ownerDocument||typeof G?.L!=='function'||typeof G.ExtractionHubTabs?.create!=='function'||typeof G.ExtractionHubModel?.selectHub!=='function')throw Error('EXTRACTION_UI_PORTS');
  if(!ROUTES.includes(options.route||'hub'))throw Error('EXTRACTION_UI_ROUTE');
  const doc=host.ownerDocument,win=doc.defaultView,previous=opener||doc.activeElement,uid='extraction-game-'+(++serial);
  const itemIcons=options.itemIconsEnabled===true&&typeof G.ExtractionItemIcons?.create==='function'?G.ExtractionItemIcons.create({enabled:true,G,document:doc,labelContract:options.itemLabelContract}):null;
  const L=(key,...args)=>G.L(key,...args),say=(key,...args)=>L('extractionUI.'+key,...args);
  // Resolve required shell text transactionally; native missing-key behavior is preserved.
  const keys=['prepare','result','market','back','start','backpack','pocket','storage','tool','boots','charm','lantern','success','lost','unlisted','score','balance','unknown','economy','inspect','refresh','buy','loading'];
  const labels=Object.fromEntries(keys.map(k=>[k,say(k)]));
  const hubName=L('extraction.hub.name'),currency=L('extraction.currency');
  const statusLabels={disabled:L('extraction.hub.off'),empty:L('extraction.hub.empty'),error:L('extraction.hub.error'),ready:'',loading:labels.loading};
  const tabs=G.ExtractionHubTabs.create({enabled:true,document:doc,readOnly:true,status:false});
  const node=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const screen=node('section','scr dim extraction-game-screen');screen.setAttribute('role','dialog');screen.setAttribute('aria-modal','true');screen.setAttribute('aria-labelledby',uid+'-title');screen.dataset.nativeReady='false';
  const shell=node('div','box extraction-game-shell'),head=node('header','extraction-game-head'),title=node('h1','',hubName);title.id=uid+'-title';
  const back=node('button','btn small ghost',labels.back);back.type='button';const balance=node('p','extraction-game-balance',labels.balance+': —');head.append(back,title,balance);
  const nav=node('nav','extraction-game-nav');nav.setAttribute('aria-label',hubName);
  const routes={hub:hubName,preparation:labels.prepare,result:labels.result,market:labels.market},routeButtons=new Map();
  for(const id of ROUTES){const b=node('button','gen-tab',routes[id]);b.type='button';b.dataset.extractionRoute=id;routeButtons.set(id,b);nav.append(b);}
  const message=node('p','extraction-game-status');message.setAttribute('role','status');message.setAttribute('aria-live','polite');
  const content=node('main','extraction-game-content');content.tabIndex=-1;
  const legal=node('footer','extraction-game-credits'),notice=node('span','',L('html.f194261c14')),credits=node('a','',L('extractionUI.credits'));credits.href=creditsURL;legal.append(notice,credits);
  shell.append(head,nav,message,content,legal);screen.append(shell);
  let disposed=false,generation=0,route=options.route||'hub',pending=Promise.resolve(false),hub=null,tabPanel=null,tabButtons=null,status='empty',startButton=null,canStartHub=false;
  const listeners=[],pageListeners=[],leases=[];let unsubscribe=null;
  function listen(n,type,fn,page=false){n.addEventListener(type,fn);(page?pageListeners:listeners).push(()=>n.removeEventListener(type,fn));}
  function clearPage(){for(const off of pageListeners.splice(0))off();content.replaceChildren();tabPanel=null;tabButtons=null;startButton=null;}
  function setStatus(next){status=next;message.textContent=statusLabels[next]??statusLabels.error;content.setAttribute('aria-busy',String(next==='loading'));}
  const number=v=>typeof v==='number'&&Number.isFinite(v)?String(v):'—';
  function setBalance(value){balance.textContent=labels.balance+': '+number(typeof value==='number'&&Number.isFinite(value)&&value>=0?value:undefined);}
  const validReceipt=receipt=>!!receipt&&receipt.ok===true&&[0,1].includes(receipt.listed)&&['value','shards'].every(k=>typeof receipt[k]==='number'&&Number.isFinite(receipt[k])&&receipt[k]>=0);
  const validMarket=data=>!!data&&Array.isArray(data.offers);
  function itemName(item){if(typeof item?.nameKey!=='string')return labels.unknown;try{return L(item.nameKey);}catch{return labels.unknown;}}
  function renderHub(view){
   if(disposed||route!=='hub'||!tabPanel)return;
   setStatus(view.status);if(startButton&&canStartHub)startButton.disabled=view.status==='disabled';tabPanel.replaceChildren();tabPanel.setAttribute('aria-labelledby',uid+'-tab-'+view.active);
   for(const [id,b]of tabButtons){b.tabIndex=id===view.active?0:-1;b.disabled=!view.enabled;b.setAttribute('aria-selected',String(id===view.active));}
   if(view.status!=='ready')return;
   if(view.active==='leaderboard'){
    const table=node('table','on-table extraction-game-board'),caption=node('caption','',L('extraction.board.title')),tr=node('tr');
    for(const key of ['rank','player','score']){const th=node('th','',key==='player'?L('extraction.hub.player'):say(key));th.setAttribute('scope','col');tr.append(th);}
    const thead=node('thead');thead.append(tr);const tbody=node('tbody');
    for(const row of view.rows){const line=node('tr'),nick=node('td','',row.nick);nick.setAttribute('translate','no');line.append(node('td','',number(row.rank)),nick,node('td','',number(row.value)));tbody.append(line);}
    table.append(caption,thead,tbody);tabPanel.append(table);
   }else{
    const list=node('ol','extraction-game-track');
    for(const row of view.rows){const li=node('li','panel extraction-game-card');
     const name=view.active==='track'?say('tier',row.tier):(()=>{try{return say('achievement.'+row.id);}catch{return labels.unknown;}})();
     li.append(node('h3','',name),node('p','',number(row.progress)+' / '+number(row.target)),node('p','',currency+': '+number(row.reward)));
     if(typeof row.progress==='number'&&typeof row.target==='number'&&row.target>0){const p=node('div','stat extraction-game-stat'),track=node('div','bar'),fill=node('i');fill.setAttribute('style','width:'+Math.max(0,Math.min(100,Math.round(row.progress/row.target*100)))+'%');track.append(fill);p.append(track);p.setAttribute('role','progressbar');p.setAttribute('aria-valuemin','0');p.setAttribute('aria-valuemax',String(row.target));p.setAttribute('aria-valuenow',String(Math.min(row.progress,row.target)));p.setAttribute('aria-label',name);li.append(p);}
     // Progress and reward rows never authorize a claim or create an economic action.
     list.append(li);
    }tabPanel.append(list);
   }
  }
  function hubShell(){
   const hero=node('section','panel extraction-game-hero');hero.append(node('h2','',hubName),node('p','',say('valley')));
   const prepare=node('button','btn',labels.prepare);prepare.type='button';listen(prepare,'click',()=>navigate('preparation'),true);
   // X4c-3: with a caller-owned start port the hub starts the run (hub closes first); without one it keeps the inert, labelled placeholder.
   const canStart=typeof ports.start==='function';
   const start=node('button','btn gold extraction-game-primary',labels.start);start.type='button';startButton=start;canStartHub=canStart;
   // X5-N3: no actionable start while the hub reports the event as unavailable; the server stays the authority.
   if(canStart){start.disabled=tabs.view().status==='disabled';listen(start,'click',()=>{if(start.disabled)return;close();void ports.start();},true);hero.append(prepare,start);}
   else{start.disabled=true;start.setAttribute('aria-describedby',uid+'-no-runtime');const unavailable=node('p','',labels.unknown);unavailable.id=uid+'-no-runtime';hero.append(prepare,start,unavailable);}
   const nav=node('div','extraction-game-tabs');nav.setAttribute('role','tablist');nav.setAttribute('aria-label',hubName);tabButtons=new Map();
   tabPanel=node('section','panel extraction-game-tabpanel');tabPanel.id=uid+'-tabpanel';tabPanel.setAttribute('role','tabpanel');tabPanel.tabIndex=0;
   for(const id of ['track','achievements','leaderboard']){const b=node('button','gen-tab',L(id==='track'?'extraction.track.title':id==='achievements'?'extraction.ach.title':'extraction.board.title'));b.type='button';b.id=uid+'-tab-'+id;b.setAttribute('role','tab');b.setAttribute('aria-controls',tabPanel.id);b.dataset.extractionTab=id;listen(b,'click',()=>{tabs.setTab(id);b.focus();},true);tabButtons.set(id,b);nav.append(b);}
   listen(nav,'keydown',e=>{const ids=[...tabButtons.keys()],at=ids.indexOf(tabs.active);let next;if(e.key==='ArrowRight')next=(at+1)%3;else if(e.key==='ArrowLeft')next=(at+2)%3;else if(e.key==='Home')next=0;else if(e.key==='End')next=2;else return;e.preventDefault();e.stopPropagation?.();tabs.setTab(ids[next]);tabButtons.get(ids[next]).focus();},true);
   content.append(hero,nav,tabPanel);renderHub(tabs.view());
  }
  function group(title,data){
   const section=node('section','panel extraction-game-panel');section.append(node('h2','',title));
   if(!data||!Array.isArray(data.items)||!Number.isInteger(data.capacity)||data.capacity<0||data.items.length>data.capacity){section.append(node('p','',labels.unknown));return section;}
   section.append(node('p','',data.items.length+' / '+data.capacity));
   const list=node('ul','extraction-game-items');for(const item of data.items){const li=node('li'),identity=itemIcons?.render(item);if(identity)li.append(identity);else li.textContent=itemName(item);list.append(li);}section.append(list);return section;
  }
  function preparation(data){
   content.append(node('h2','',labels.prepare));
   const snapshot=data?.schema==='extraction-preparation/1'?data:null;
   if(!snapshot)content.append(node('p','',labels.unknown));
   const grid=node('div','extraction-game-slots'),detail=node('p','extraction-game-item-detail',labels.inspect);detail.setAttribute('role','status');
   for(const id of ['tool','boots','charm','lantern']){const b=node('button','cell extraction-game-slot',labels[id]);b.type='button';b.dataset.equipmentSlot=id;
    const item=snapshot?.equipment?.[id];b.disabled=!item;b.append(node('span','',itemName(item)));b.setAttribute('aria-pressed','false');listen(b,'click',()=>{for(const other of grid.querySelectorAll('button'))other.setAttribute('aria-pressed',String(other===b));detail.textContent=itemName(item);b.focus();},true);grid.append(b);}
   content.append(grid,detail,group(labels.backpack,snapshot?.backpack),group(labels.pocket,snapshot?.pocket),group(labels.storage,snapshot?.storage));
  }
  function result(receipt){
   const available=validReceipt(receipt);
   if(!available)content.append(node('p','',L('extractionResult.pending')));
   const title=!available?labels.result:receipt.status==='lost'?labels.lost:receipt.listed===1?labels.success:labels.unlisted;
   content.append(node('h2','',title));
   const metrics=node('dl','panel extraction-game-metrics');for(const [key,label]of [['value',labels.score],['shards',currency],['balance',labels.balance]])metrics.append(node('dt','',label),node('dd','',number(available?receipt[key]:undefined)));content.append(metrics);
   // Server receipt has no equipment/pocket manifest. Never assert item retention or payment from local logic.
   content.append(node('p','',L('extractionResult.itemsUnavailable')));
   const back=node('button','btn gold extraction-game-primary',hubName);back.type='button';listen(back,'click',()=>navigate('hub'),true);content.append(back);
  }
  function market(data){
   content.append(node('h2','',labels.market),node('p','',labels.economy));
   const available=validMarket(data);
   if(!available)content.append(node('p','',labels.unknown));
   const list=node('ul','extraction-game-offers');
   for(const offer of available?data.offers:[]){const li=node('li','panel extraction-game-card');let name=labels.unknown;
    try{name=L('extraction.item.'+offer.itemKey);}catch{/* Missing item catalog stays unavailable. */}
    const buy=node('button','btn small',labels.buy);buy.type='button';buy.disabled=true;li.append(node('h3','',name),node('p','',currency+': '+number(offer.price)),buy);list.append(li);}
   const refresh=node('button','btn small',labels.refresh);refresh.type='button';refresh.disabled=true;content.append(list,refresh);
  }
  function display(data){
   if(route==='hub'){
    hub=G.ExtractionHubModel.selectHub(data||{});
    setBalance(hub.errors?.state||hub.status==='disabled'?undefined:data?.state?.me?.balance);
    tabs.setData({...G.ExtractionHubModel.tabData(hub),state:data?.state,board:data?.board,errors:hub.errors,enabled:hub.status!=='disabled'});
   }else{setBalance((route==='result'&&validReceipt(data))||(route==='market'&&validMarket(data))?data.balance:undefined);setStatus((route==='result'?validReceipt(data):route==='market'?validMarket(data):data?.schema==='extraction-preparation/1')?'ready':'empty');if(route==='preparation')preparation(data);else if(route==='result')result(data);else market(data);}
  }
  function refresh(){
   if(disposed)return Promise.resolve(false);const ticket=++generation,current=route;
   setBalance(undefined);clearPage();if(route==='hub'){hubShell();tabs.setLoading();}setStatus('loading');
   const key={hub:'readHub',preparation:'readPreparation',result:'readResult',market:'readMarketSnapshot'}[route];
   // No fetch here: market GET can mutate its day. Only caller-owned pre-read snapshots are consumed.
   pending=(async()=>{try{
    const read=ports[key];const data=typeof read==='function'?await read():null;
    if(disposed||ticket!==generation||current!==route)return false;display(data);return true;
   }catch(error){if(disposed||ticket!==generation||current!==route)return false;setBalance(undefined);clearPage();setStatus('error');return false;}})();return pending;
  }
  function navigate(next){if(disposed||!ROUTES.includes(next))return false;route=next;for(const [id,b]of routeButtons)b.setAttribute('aria-current',id===route?'page':'false');refresh();routeButtons.get(next).focus();return true;}
  function dispose(){if(disposed)return;disposed=true;generation++;unsubscribe?.();unsubscribe=null;clearPage();tabs.destroy();for(const off of listeners.splice(0))off();screen.remove();for(const [n,old]of leases)n.inert=old;if(previous?.isConnected)previous.focus();}
  function close(){if(disposed)return;dispose();if(typeof onClose==='function')onClose();}
  try{
   for(const [id,b]of routeButtons)listen(b,'click',()=>navigate(id));listen(back,'click',close);
   listen(screen,'keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation?.();close();return;}
    if(e.key==='Tab'){const controls=Array.from(screen.querySelectorAll('button,a,[tabindex]')).filter(n=>!n.disabled&&!n.hidden&&n.tabIndex>=0),at=controls.indexOf(doc.activeElement);if(!controls.length)return;
     if(e.shiftKey&&at<=0){e.preventDefault();controls[controls.length-1].focus();}else if(!e.shiftKey&&(at===controls.length-1||at<0)){e.preventDefault();controls[0].focus();}}
   });
   if(win)listen(win,'pagehide',dispose);
   unsubscribe=tabs.subscribe(renderHub);
   for(const child of host.children){leases.push([child,child.inert]);child.inert=true;}
   host.append(screen);navigate(route);
  }catch(error){dispose();throw error;}
  return Object.freeze({enabled:true,nativeReady:false,element:screen,navigate,refresh,settled:()=>pending,close,dispose,
   snapshot:()=>Object.freeze({route,status,disposed,enabled:!disposed,nativeReady:false,economyEnabled:false})});
 }
 return Object.freeze({mount,ROUTES,enabled:false,nativeReady:false});
});
