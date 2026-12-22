import {createMenuEntry} from './native/menu-entry.mjs';
import {createNativePresenter} from './native/presenter.mjs';
import {registerExtractionCatalogs} from './native/catalog-input.mjs';
// Explicit Mega7 composition entry; import alone never mounts or enables an Extraction menu entry.
export function composeExtractionEntry(options={}){
 if(options.EXTRACTION_ENABLED!==true)return Object.freeze({enabled:false,registered:false,nativeReady:false,mounted:false,mountMenu:()=>false,open:async()=>false,openNative:async()=>false,refresh:async()=>false,dispose(){}});
 const {G,document:doc,window:win,readProvider}=options;
 for(const [name,method]of [['ExtractionInterface','create'],['ExtractionStatePresentation','create'],['ExtractionGameUI','mount'],['ExtractionPhaseScenes','create'],['ExtractionRunPlates','mount']])if(typeof G?.[name]?.[method]!=='function')throw Error('EXTRACTION_COMPONENTS_REQUIRED:'+name);
 const catalogs=registerExtractionCatalogs({G,root:win});
 const presenter=createNativePresenter({...options,readProvider:()=>{const provider=typeof readProvider==='function'?readProvider():null;return provider?{...provider,catalog:catalogs[G.I18n.lang]}:null;}});
 const entry=createMenuEntry({EXTRACTION_ENABLED:true,G,document:doc,presenter});
 let mounted;try{mounted=entry.mountMenu();}catch(error){entry.dispose();presenter.dispose();throw error;}
 return Object.freeze({enabled:false,registered:false,nativeReady:false,mounted,mountMenu:entry.mountMenu,open:entry.open,openNative:presenter.openNative,refresh:presenter.refresh,dispose(){try{entry.dispose();}finally{presenter.dispose();}}});
}
