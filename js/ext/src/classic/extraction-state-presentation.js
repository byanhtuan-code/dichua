const globalThis = Object.create(self, { G: { value: G } }); // S1b: the bundle keeps G private; these scripts read it as globalThis.G
(function(root,factory){'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.G.ExtractionStatePresentation=api;})(globalThis,function(){
 'use strict';
 function create(options={}){
  if(options.enabled!==true)return Object.freeze({enabled:false,nativeReady:false,refreshState:async()=>false,dispose(){},snapshot:()=>({enabled:false,nativeReady:false,status:'off'})});
  const {G,surface,phaseState,readSnapshot,profile,statusNode,showSequence=false,reducedMotion=true}=options;
  if(typeof G?.L!=='function'||typeof surface?.showRun!=='function'||typeof surface?.showMenu!=='function'||typeof surface?.dispose!=='function'||typeof readSnapshot!=='function'||typeof phaseState?.project!=='function'||typeof phaseState?.createHudReader!=='function'||typeof phaseState?.transitionAllowed!=='function')throw Error('EXTRACTION_STATE_PRESENTATION_PORTS');
  if(!['desktop','phone'].includes(profile))throw Error('PHASE_PROFILE');
  // The injected contract owns all state/value validation. This layer owns only presentation lifetime.
  const unavailable=G.L('extractionUI.unknown');
  let dead=false,suspended=false,reading=false,epoch=0,phase=null,lastPhase=null,status='idle',failure=null;
  const listeners=[],win=options.host?.ownerDocument?.defaultView;
  function unbind(){for(const off of listeners.splice(0))off();}
  function listen(node,type,fn){node.addEventListener(type,fn);listeners.push(()=>node.removeEventListener(type,fn));}
  function suspend(){if(dead)return;suspended=true;++epoch;status='menu';unbind();}
  function refuse(code){unbind();surface.close();phase=null;status='unavailable';failure=code;if(statusNode)statusNode.textContent=unavailable;return false;}
  function bindReturn(view,isScene){
   const node=view.element;
   listen(node,'keydown',event=>{if(event.key==='Escape')suspend();});
   if(isScene){
    const controls=Array.from(node.querySelectorAll('button'));
    // These phases describe the host's state; they cannot advance or select a different state.
    for(const [index,button]of controls.slice(0,3).entries()){button.disabled=true;button.setAttribute('aria-current',index===['idle','charging','launch'].indexOf(phase)?'step':'false');}
    if(controls[3]){listen(controls[3],'click',suspend);controls[3].focus();}
   }else{
    listen(node,'click',()=>{if(surface.view!==view||view.snapshot().route!=='result')suspend();});
   }
  }
  async function refreshState(){
   if(dead||suspended||reading)return false;
   const ticket=++epoch;let projected;
   try{
    reading=true;projected=phaseState.project(readSnapshot());
   }catch(error){if(dead||ticket!==epoch)return false;return refuse(error?.message||'PHASE_STATE');}
   finally{reading=false;}
   if(dead||ticket!==epoch)return false;
   if(projected?.ok!==true)return refuse(projected?.code||'PHASE_STATE');
   if(lastPhase&&lastPhase!==projected.phase&&!phaseState.transitionAllowed(lastPhase,projected.phase))return refuse('PHASE_TRANSITION');
   unbind();failure=null;
   try{
    if(projected.phase==='result'){
     // Outcome comes from the phase contract; reward/value/balance still come only from readResult.
     const key={success:'success',failure:'lost',abandoned:'lost',unavailable:'unknown'}[projected.resultStatus];
     if(!key)return refuse('PHASE_RESULT_STATUS');
     const title=G.L('extractionUI.'+key);
     if(!surface.showMenu('result'))return refuse('PHASE_RESULT_UI');
     const view=surface.view;phase='result';lastPhase='result';status='loading-result';bindReturn(view,false);
     await view.settled();
     if(dead||suspended||ticket!==epoch||surface.view!==view||view.snapshot().route!=='result')return false;
     const heading=view.element.querySelector('main')?.querySelector('h2');
     if(!heading)return refuse('PHASE_RESULT_UI');
     heading.textContent=title;heading.setAttribute('data-phase-outcome',projected.resultStatus);status='result';return true;
    }
    const reader=phaseState.createHudReader(()=>projected);
    if(!surface.showRun({profile,phase:projected.scenePhase,readValues:reader,showSequence,reducedMotion}))return refuse('PHASE_SCENE_UNAVAILABLE');
    if(dead||ticket!==epoch){surface.close();return false;}
    phase=projected.phase;lastPhase=projected.phase;status='scene';bindReturn(surface.view,true);return true;
   }catch(error){if(dead||ticket!==epoch)return false;return refuse(error?.message||'PHASE_STATE');}
  }
  function dispose(){if(dead)return;dead=true;++epoch;unbind();win?.removeEventListener('pagehide',dispose);surface.dispose();phase=null;status='disposed';}
  win?.addEventListener('pagehide',dispose);
  return Object.freeze({enabled:false,nativeReady:false,refreshState,dispose,snapshot:()=>Object.freeze({enabled:false,nativeReady:false,disposed:dead,suspended,phase,status,failure})});
 }
 return Object.freeze({create,enabled:false,registered:false,nativeReady:false});
});

(function(root,factory){'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.G.ExtractionItemIcons=api;})(globalThis,function(){
 'use strict';
 const IDS=Object.freeze(['crate','vault','supply','vault-key','ration','tonic','flare']);
 const own=(o,k)=>!!o&&Object.prototype.hasOwnProperty.call(o,k);
 function resolve(input){
  if(typeof input==='string')return IDS.includes(input)?input:null;
  if(!input||typeof input!=='object')return null;
  // Server item identities take precedence over optional presentation metadata.
  if(own(input,'itemKey')){
   if(typeof input.itemKey!=='string')return null;
   if(/^key-vault-[1-5]$/.test(input.itemKey))return 'vault-key';
   const match=/^consumable-(ration|tonic|flare)-[1-5]$/.exec(input.itemKey);
   return match?match[1]:null;
  }
  if(own(input,'boxType'))return ['crate','vault','supply'].includes(input.boxType)?input.boxType:null;
  return own(input,'iconId')&&IDS.includes(input.iconId)?input.iconId:null;
 }
 function create(options={}){
  // Default OFF must not inspect DOM, locale, dictionary or snapshot ports.
  if(options.enabled!==true)return Object.freeze({enabled:false,nativeReady:false,render:()=>null});
  const {G,document:doc,labelContract}=options;
  if(!doc?.createElement||typeof G?.L!=='function')throw Error('EXTRACTION_ITEM_ICON_PORTS');
  function render(input){
   const id=resolve(input),locale=G.I18n?.lang;
   // C2 owns both the final mapping and each explicit own-locale value.
   if(!id||!labelContract||labelContract.locale!==locale||!own(labelContract.keys,id))return null;
   const key=labelContract.keys[id],catalog=labelContract.catalog;
   if(typeof key!=='string'||!own(catalog,key)||typeof catalog[key]!=='string'||!catalog[key].trim()||catalog[key]===key)return null;
   let label;try{label=G.L(key);}catch{return null;}
   if(label!==catalog[key])return null;
   const row=doc.createElement('span');row.className='extraction-item-identity';row.dataset.extractionItemIcon=id;
   const image=doc.createElement('img');image.className='extraction-item-icon';image.width=32;image.height=32;
   image.alt='';image.setAttribute('aria-hidden','true');image.draggable=false;
   // The adjacent dictionary label remains available if the asset fails to load.
   image.addEventListener('error',()=>{image.hidden=true;row.dataset.iconUnavailable='asset';},{once:true});
   image.src='assets/extraction/items/'+id+'-32.png';
   const text=doc.createElement('span');text.className='extraction-item-label';text.textContent=label;
   row.append(image,text);return row;
  }
  return Object.freeze({enabled:true,nativeReady:false,render});
 }
 return Object.freeze({IDS,resolve,create,enabled:false,registered:false,nativeReady:false});
});

/* C2 Extraction item identity labels (7 ids x 12 locales). DRAFT translations. Load before native i18n. */
(function(root){'use strict';
 const LANGS=["en","ru","es","pt-BR","fr","de","zh","zh-Hant","ja","tr","it","vi"];
 const IDS=Object.freeze(["crate","vault","supply","vault-key","ration","tonic","flare"]);
 const NAME_KEYS=Object.freeze({"crate":"extraction.item.crate.name","vault":"extraction.item.vault.name","supply":"extraction.item.supply.name","vault-key":"extraction.item.vault-key.name","ration":"extraction.item.ration.name","tonic":"extraction.item.tonic.name","flare":"extraction.item.flare.name"});
 const values={"en":{"extraction.item.crate.name":"Salvage Crate","extraction.item.crate.desc":"A closed timber crate from the valley.","extraction.item.vault.name":"Vault","extraction.item.vault.desc":"A reinforced cache, locked until opened with a vault key.","extraction.item.supply.name":"Supply Case","extraction.item.supply.desc":"A tied case holding consumables.","extraction.item.vault-key.name":"Vault Key","extraction.item.vault-key.desc":"A brass key that unlocks one vault.","extraction.item.ration.name":"Ration","extraction.item.ration.desc":"A wrapped ration for the run.","extraction.item.tonic.name":"Tonic","extraction.item.tonic.desc":"A corked bottle of tonic.","extraction.item.flare.name":"Flare","extraction.item.flare.desc":"An unlit flare stick."},"ru":{"extraction.item.crate.name":"Ящик улова","extraction.item.crate.desc":"Закрытый деревянный ящик из долины.","extraction.item.vault.name":"Хранилище","extraction.item.vault.desc":"Укреплённый тайник, запертый до открытия ключом от хранилища.","extraction.item.supply.name":"Ящик припасов","extraction.item.supply.desc":"Перевязанный ящик с расходниками.","extraction.item.vault-key.name":"Ключ от хранилища","extraction.item.vault-key.desc":"Латунный ключ, отпирающий одно хранилище.","extraction.item.ration.name":"Паёк","extraction.item.ration.desc":"Завёрнутый паёк для вылазки.","extraction.item.tonic.name":"Тоник","extraction.item.tonic.desc":"Закупоренная бутылка тоника.","extraction.item.flare.name":"Фальшфейер","extraction.item.flare.desc":"Незажжённый фальшфейер."},"es":{"extraction.item.crate.name":"Caja de rescate","extraction.item.crate.desc":"Una caja de madera cerrada del valle.","extraction.item.vault.name":"Cámara","extraction.item.vault.desc":"Una cámara reforzada, cerrada hasta abrirla con una llave de cámara.","extraction.item.supply.name":"Caja de suministros","extraction.item.supply.desc":"Una caja atada con consumibles.","extraction.item.vault-key.name":"Llave de cámara","extraction.item.vault-key.desc":"Una llave de latón que abre una cámara.","extraction.item.ration.name":"Ración","extraction.item.ration.desc":"Una ración envuelta para la incursión.","extraction.item.tonic.name":"Tónico","extraction.item.tonic.desc":"Una botella de tónico con corcho.","extraction.item.flare.name":"Bengala","extraction.item.flare.desc":"Una bengala sin encender."},"pt-BR":{"extraction.item.crate.name":"Caixa de resgate","extraction.item.crate.desc":"Uma caixa de madeira fechada do vale.","extraction.item.vault.name":"Cofre","extraction.item.vault.desc":"Um cofre reforçado, trancado até ser aberto com uma chave de cofre.","extraction.item.supply.name":"Caixa de suprimentos","extraction.item.supply.desc":"Uma caixa amarrada com consumíveis.","extraction.item.vault-key.name":"Chave de cofre","extraction.item.vault-key.desc":"Uma chave de latão que abre um cofre.","extraction.item.ration.name":"Ração","extraction.item.ration.desc":"Uma ração embrulhada para a incursão.","extraction.item.tonic.name":"Tônico","extraction.item.tonic.desc":"Uma garrafa de tônico com cortiça.","extraction.item.flare.name":"Sinalizador","extraction.item.flare.desc":"Um sinalizador apagado."},"fr":{"extraction.item.crate.name":"Caisse de récupération","extraction.item.crate.desc":"Une caisse de bois fermée de la vallée.","extraction.item.vault.name":"Coffre","extraction.item.vault.desc":"Un coffre renforcé, verrouillé jusqu’à ouverture avec une clé de coffre.","extraction.item.supply.name":"Caisse de provisions","extraction.item.supply.desc":"Une caisse ficelée de consommables.","extraction.item.vault-key.name":"Clé de coffre","extraction.item.vault-key.desc":"Une clé de laiton qui ouvre un coffre.","extraction.item.ration.name":"Ration","extraction.item.ration.desc":"Une ration emballée pour l’expédition.","extraction.item.tonic.name":"Tonique","extraction.item.tonic.desc":"Une bouteille de tonique bouchée.","extraction.item.flare.name":"Fusée de détresse","extraction.item.flare.desc":"Une fusée de détresse non allumée."},"de":{"extraction.item.crate.name":"Bergungskiste","extraction.item.crate.desc":"Eine geschlossene Holzkiste aus dem Tal.","extraction.item.vault.name":"Tresor","extraction.item.vault.desc":"Ein verstärkter Tresor, verschlossen bis zum Öffnen mit einem Tresorschlüssel.","extraction.item.supply.name":"Vorratskiste","extraction.item.supply.desc":"Eine verschnürte Kiste mit Verbrauchsgütern.","extraction.item.vault-key.name":"Tresorschlüssel","extraction.item.vault-key.desc":"Ein Messingschlüssel, der einen Tresor öffnet.","extraction.item.ration.name":"Ration","extraction.item.ration.desc":"Eine verpackte Ration für den Ausflug.","extraction.item.tonic.name":"Tonikum","extraction.item.tonic.desc":"Eine verkorkte Flasche Tonikum.","extraction.item.flare.name":"Leuchtfackel","extraction.item.flare.desc":"Eine nicht entzündete Leuchtfackel."},"zh":{"extraction.item.crate.name":"回收箱","extraction.item.crate.desc":"来自山谷的封闭木箱。","extraction.item.vault.name":"宝库","extraction.item.vault.desc":"加固宝库，需用宝库钥匙开启。","extraction.item.supply.name":"补给箱","extraction.item.supply.desc":"系好的补给箱，装有消耗品。","extraction.item.vault-key.name":"宝库钥匙","extraction.item.vault-key.desc":"开启一座宝库的黄铜钥匙。","extraction.item.ration.name":"口粮","extraction.item.ration.desc":"为本次行动包好的口粮。","extraction.item.tonic.name":"补剂","extraction.item.tonic.desc":"一瓶带软木塞的补剂。","extraction.item.flare.name":"信号棒","extraction.item.flare.desc":"未点燃的信号棒。"},"zh-Hant":{"extraction.item.crate.name":"回收箱","extraction.item.crate.desc":"來自山谷的封閉木箱。","extraction.item.vault.name":"寶庫","extraction.item.vault.desc":"加固寶庫，需用寶庫鑰匙開啟。","extraction.item.supply.name":"補給箱","extraction.item.supply.desc":"綁好的補給箱，裝有消耗品。","extraction.item.vault-key.name":"寶庫鑰匙","extraction.item.vault-key.desc":"開啟一座寶庫的黃銅鑰匙。","extraction.item.ration.name":"口糧","extraction.item.ration.desc":"為本次行動包好的口糧。","extraction.item.tonic.name":"補劑","extraction.item.tonic.desc":"一瓶帶軟木塞的補劑。","extraction.item.flare.name":"信號棒","extraction.item.flare.desc":"未點燃的信號棒。"},"ja":{"extraction.item.crate.name":"回収箱","extraction.item.crate.desc":"谷から持ち帰った閉じた木箱。","extraction.item.vault.name":"保管庫","extraction.item.vault.desc":"保管庫の鍵で開けるまで閉ざされた頑丈な保管庫。","extraction.item.supply.name":"補給箱","extraction.item.supply.desc":"消耗品が入った紐掛けの補給箱。","extraction.item.vault-key.name":"保管庫の鍵","extraction.item.vault-key.desc":"保管庫を一つ開ける真鍮の鍵。","extraction.item.ration.name":"携帯食","extraction.item.ration.desc":"探索のために包んだ携帯食。","extraction.item.tonic.name":"滋養薬","extraction.item.tonic.desc":"コルク栓をした滋養薬の瓶。","extraction.item.flare.name":"発炎筒","extraction.item.flare.desc":"まだ点火していない発炎筒。"},"tr":{"extraction.item.crate.name":"Kurtarma sandığı","extraction.item.crate.desc":"Vadiden çıkan kapalı ahşap sandık.","extraction.item.vault.name":"Kasa","extraction.item.vault.desc":"Kasa anahtarıyla açılana dek kilitli, güçlendirilmiş kasa.","extraction.item.supply.name":"İkmal sandığı","extraction.item.supply.desc":"Sarf malzemesi taşıyan bağlı sandık.","extraction.item.vault-key.name":"Kasa anahtarı","extraction.item.vault-key.desc":"Bir kasayı açan pirinç anahtar.","extraction.item.ration.name":"Tayın","extraction.item.ration.desc":"Sefer için sarılmış tayın.","extraction.item.tonic.name":"Tonik","extraction.item.tonic.desc":"Mantar tıpalı bir tonik şişesi.","extraction.item.flare.name":"İşaret fişeği","extraction.item.flare.desc":"Yanmamış bir işaret fişeği."},"it":{"extraction.item.crate.name":"Cassa di recupero","extraction.item.crate.desc":"Una cassa di legno chiusa della valle.","extraction.item.vault.name":"Caveau","extraction.item.vault.desc":"Un caveau rinforzato, chiuso finché non lo si apre con una chiave del caveau.","extraction.item.supply.name":"Cassa di provviste","extraction.item.supply.desc":"Una cassa legata con consumabili.","extraction.item.vault-key.name":"Chiave del caveau","extraction.item.vault-key.desc":"Una chiave d’ottone che apre un caveau.","extraction.item.ration.name":"Razione","extraction.item.ration.desc":"Una razione incartata per la spedizione.","extraction.item.tonic.name":"Tonico","extraction.item.tonic.desc":"Una bottiglia di tonico tappata.","extraction.item.flare.name":"Bengala luminosa","extraction.item.flare.desc":"Una bengala luminosa spenta."},"vi":{"extraction.item.crate.name":"Hộp thu hồi","extraction.item.crate.desc":"Một hộp gỗ đóng kín lấy từ thung lũng.","extraction.item.vault.name":"Kho báu","extraction.item.vault.desc":"Kho báu gia cố, khóa cho đến khi mở bằng chìa khóa kho báu.","extraction.item.supply.name":"Hộp tiếp tế","extraction.item.supply.desc":"Hộp tiếp tế buộc dây đựng vật phẩm tiêu hao.","extraction.item.vault-key.name":"Chìa khóa kho báu","extraction.item.vault-key.desc":"Chìa khóa đồng thau mở một kho báu.","extraction.item.ration.name":"Khẩu phần","extraction.item.ration.desc":"Khẩu phần gói sẵn cho chuyến đi.","extraction.item.tonic.name":"Thuốc bổ","extraction.item.tonic.desc":"Một chai thuốc bổ đậy nút bần.","extraction.item.flare.name":"Pháo sáng","extraction.item.flare.desc":"Một pháo sáng chưa đốt."}};
 function catalog(locale){const v=values[locale];if(!v)return null;return Object.assign({},v);}
 function contract(locale){const c=catalog(locale);return c?Object.freeze({locale,keys:NAME_KEYS,catalog:c}):null;}
 const api=Object.freeze({schema:"extraction-item-labels/1",IDS,LANGS,NAME_KEYS,catalog,contract,values});
 const store=root.PT_LOCALES||(root.PT_LOCALES={});
 for(const language of LANGS)store[language]=Object.assign(store[language]||{},values[language]);
 if(root.G&&root.G.I18n&&typeof root.G.I18n.register==='function'){for(const language of LANGS)root.G.I18n.register(language,values[language]);}
 if(root.G){root.G.ExtractionItemLabels=api;}
})(typeof globalThis!=='undefined'?globalThis:this);


