const module={exports:{}};
// Optional native-menu entry. The composition owner supplies the same local EXTRACTION_ENABLED flag.
(function(root){'use strict';
 function create(options={}){
  if(options.EXTRACTION_ENABLED!==true)return Object.freeze({enabled:false,nativeReady:false,mountMenu:()=>false,dispose(){}});
  const {G,document:doc,presenter}=options;if(typeof G?.L!=='function'||!doc||typeof presenter?.open!=='function'||typeof presenter?.close!=='function')throw Error('EXTRACTION_ENTRY_PORTS');
  let button=null,status=null,dead=false,busy=false,epoch=0;
  async function open(){if(dead||busy||!button?.isConnected)return false;busy=true;button.disabled=true;const ticket=epoch;try{const ok=await presenter.open({opener:button});if(dead||ticket!==epoch)return false;if(!ok){status.textContent=G.L('extractionUI.unknown');button.disabled=false;button.focus();}return ok===true;}catch{if(!dead){status.textContent=G.L('extractionUI.unknown');button.disabled=false;button.focus();}return false;}finally{busy=false;if(button)button.disabled=false;}}
  function mountMenu(){if(dead)return false;if(button?.isConnected)return true;const grid=doc.getElementById('scr-menu')?.querySelector('.mg-other')?.querySelector('.mg-grid');if(!grid||doc.getElementById('extraction-native-entry'))return false;
   button=doc.createElement('button');button.id='extraction-native-entry';button.className='menu-item extraction-native-entry';button.type='button';button.setAttribute('aria-haspopup','dialog');const label=doc.createElement('span');label.textContent=G.L('extraction.hub.name');status=doc.createElement('small');status.setAttribute('role','status');button.append(label,status);button.onclick=open;grid.append(button);return true;}
  function dispose(){if(dead)return;dead=true;++epoch;try{presenter.close();}finally{if(button){button.onclick=null;button.remove();}button=null;}}
  return Object.freeze({enabled:false,registered:false,nativeReady:false,mountMenu,open,dispose});
 }
 const api=Object.freeze({create,enabled:false,registered:false,nativeReady:false});if(typeof module==='object'&&module.exports)module.exports=api;else root.G.ExtractionMenuEntry=api;
})(globalThis);

export const createMenuEntry=module.exports.create;
