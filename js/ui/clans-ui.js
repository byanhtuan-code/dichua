// Standalone component; the integrator owns loading these scripts in dev.html.
G.ClansUI = (() => {
  const t=k=>G.L('clans.'+k);
  const emblems=Object.freeze(['flame','wave','leaf','bolt','star','crown','moon','sun','paw','fang','anchor','eye']);
  const errorText=code=>{const key='clans.err.'+code,value=G.L(key);return value&&value!==key?value:t('error');};
  // Pure projection: never enables payment from a draft/error response or a terminal campaign.
  const expansionModel=r=>({ready:r?.ok===true&&r?.draft!==true, draft:r?.draft===true||r?.error==='expansion-draft',
    campaign:r?.ok&&r.campaign?.state==='open'?r.campaign:null, quote:r?.ok?r.nextQuote:null,
    canOpen:r?.ok===true&&r?.draft!==true&&r.leader===true&&!r.campaign&&!!r.nextQuote,
    canCancel:r?.ok===true&&r?.draft!==true&&r.leader===true&&r.campaign?.state==='open'});
  let editingIdentity=false;
  let expansionState=null,directoryState=null,pendingContribution=null,directoryQuery={q:'',filter:'all'},memberSort='points',memberFilter='';
  function emblem(id){const img=node('img');const i=emblems.indexOf(id);img.src=i<0?'assets/ui/frames/type-'+id+'.png':'assets/clan-emblems/emblem-'+String(i+1).padStart(2,'0')+'-'+id+'@2x.png';img.alt=t('emblem.'+(i<0?'fallback':id));img.width=48;img.height=48;return img;}
  const operationKey=()=>crypto.randomUUID();
  let openTicket,answeredAt=0,hiddenView=false,panel=null,entry=null,state=null,busy=false,discovering=false,pendingOpen=false,discoverOwner=0,installed=false,generation=0,tab='members',weekState=null,locked=false;
  const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
  function button(text,fn,cls='btn'){const e=node('button',text,cls);e.type='button';e.addEventListener('click',fn);return e;}
  function statCard(label,value,cls='panel clans-stat-card'){const card=node('div',undefined,cls),text=node('div',undefined,'clans-stat-text');text.append(node('small',t(label)),node('b',String(value)));card.append(text);return card;}
  function css(){if(document.getElementById('clans-style'))return;const e=node('link');e.id='clans-style';e.rel='stylesheet';e.href='css/clans-kit.css';document.head.appendChild(e);}
  // The tile is in index.html (data-go="clans", so menu.js gives it its icon); a page without it gets none rather than a bare one.
  function tile(){const e=document.getElementById('clans-entry');if(!e)return null;
    if(!e.dataset.bound){e.dataset.bound='1';e.addEventListener('click',()=>{if(locked){openTicket=G.PanelSwitch?.begin?.();openNick();}else discover(true);});}
    const l=e.querySelector('.mg-label'),s=e.querySelector('.mg-sub');if(l)l.textContent=t('title');if(s)s.textContent=t('weeklyBoard');
    locked=false;delete e.dataset.locked;e.hidden=false;e.style.display='';G.MenuTileCache?.remember('clans',true);return e;}
  // Nickname is the ONLY missing condition exactly when the server answered no-nick: js/net/clans.js request() returns a 200 soft answer unchanged (no status), and server/pt-clans.js answers flag off (disabled, :56), signed out (401, :69), allowlist (403 access-denied + disabled, :70) before it can reach the nickname check (:72-73). Any other shape keeps the existing hidden/error behaviour.
  const nickOnly=r=>!!r&&r.ok===false&&r.error==='no-nick'&&r.disabled!==true&&r.status===undefined;
  // Locked tile: visible, reason in the subtitle, one click opens the existing nickname field (js/ui/social-ui.js NickUI); after a claim the menu reopens and discovery runs again.
  function openNick(){G.NickUI.open(()=>{locked=false;G.MenuUI.open();void discover();});}
  function lockTile(){if(!entry)entry=tile();if(!entry)return false;locked=true;entry.dataset.locked='1';const s=entry.querySelector('.mg-sub');if(s)s.textContent=t('lockedNick');return true;}
  function hideTile(){const e=document.getElementById('clans-entry');if(e){e.hidden=true;e.style.display='none';}G.MenuTileCache?.remember('clans',false);}
  function close(){generation++;editingIdentity=false;hiddenView=false;pendingOpen=false;if(panel)panel.remove();panel=null;tab='members';weekState=null;progressState=null;recordsState=null;expansionState=null;directoryState=null;directoryQuery={q:'',filter:'all'};entry?.focus();}
  // Click-open loading mark: from the tap until the clans answer settles the entry carries aria-busy and the existing clans.loading
  // text. In the shipped menu the Clans tile is a Social source (index.html class mg-social-src, hidden by css/social-menu.css) and
  // the player tapped the Social panel, so the visible Social tile carries the mark as well. Owned by one request version, so an
  // older request settling never clears a newer tap's mark; a saved subtitle comes back only while that entry still shows the mark
  // (tile()/lockTile() may already have set the real one).
  let markOwner=0,marks=[];
  const subOf=e=>e.querySelector('.mg-sub')||e.querySelector('small');
  function markLoading(version){if(!version)return;const e=document.getElementById('clans-entry');if(!e)return;
    if(!markOwner){const social=e.classList?.contains('mg-social-src')?document.getElementById('social-entry'):null;
      marks=[e,social].filter(Boolean).map(el=>({el,sub:subOf(el),saved:subOf(el)?.textContent??null}));}
    markOwner=version;for(const m of marks){m.el.setAttribute('aria-busy','true');m.el.dataset.loading='1';if(m.sub)m.sub.textContent=t('loading');}}
  function clearLoading(version){if(!markOwner||(version!==undefined&&markOwner!==version))return;markOwner=0;
    for(const m of marks){m.el.setAttribute('aria-busy','false');delete m.el.dataset.loading;if(m.sub&&m.saved!==null&&m.sub.textContent===t('loading'))m.sub.textContent=m.saved;}marks=[];}
  function reset(keepTile){clearLoading();answeredAt=0;locked=false;busy=false;badgeOwner=null;discovering=false;pendingOpen=false;discoverOwner=0;generation++;hiddenView=false;G.Clans.reset();close();if(keepTile!==true)hideTile();entry=null;state=null;pendingContribution=null;}
  function showError(code){if(panel){const el=panel.querySelector('[role=status]');el.textContent=code?errorText(code):t('error');}}
  async function act(action,body){
    if(busy)return;busy=true;const version=generation;
    if(panel)panel.querySelectorAll('button,input,select').forEach(e=>e.disabled=true);
    try {
      const r=await G.Clans.act(action,body);
      if(version!==generation)return;
      if(r.disabled){reset();return;}
      if(!r.ok){showError(r.error);return;}
      if(action==='expansion/cancel')await G.Cloud?.refresh?.();
      if(version!==generation)return;
      const next=await G.Clans.state();
      if(version!==generation)return;
      if(!next.ok){if(next.disabled)reset();else showError(next.error);return;}
      if(tab==='directory'&&next.clan)tab='members';
      if(tab==='progress'&&(!next.clan||!G.Clans.feature?.('progress'))){tab='members';progressState=null;}
      if(tab==='records'&&(!next.clan||!G.Clans.feature?.('records'))){tab='members';recordsState=null;}
      state=next;if(action==='identity')editingIdentity=false;weekState=null;if(tab==='expansion')expansionState=await G.Clans.expansion();if(version!==generation)return;render();
    } finally {busy=false;if(panel)panel.querySelectorAll('button,input,select').forEach(e=>e.disabled=e.dataset.locked==='true');replayDirectory();}
  }
  function field(label,type='text'){const wrap=node('label',undefined,'clans-field');wrap.append(node('span',t(label)));const input=node(type==='select'?'select':'input',undefined,'field');if(type!=='select')input.type=type;wrap.append(input);return {wrap,input};}
  // Kit chip group (.chips > .chip, .on = selected) instead of a native select: one value, buttons never submit the form.
  function chips(labelKey,values,current,labelOf,kind){
    const wrap=node('div',undefined,'clans-field clans-choice'),row=node('div',undefined,'chips clans-chips');wrap.append(node('span',t(labelKey)),row);let value=current;const buttons=[];
    for(const v of values){const base=kind==='emblem'?'cell clans-emblem-pick':'chip',b=node('button',undefined,base);b.type='button';b.dataset.value=v;if(kind==='emblem'){b.append(emblem(v));b.setAttribute('aria-label',labelOf(v));b.title=labelOf(v);}else b.textContent=labelOf(v);
      b.setAttribute('role','radio');const mark=()=>{const on=v===value;b.className=base+(on?' on':'');b.setAttribute('aria-checked',String(on));};b.addEventListener('click',()=>{value=v;buttons.forEach(x=>x.mark());});b.mark=mark;mark();buttons.push(b);row.append(b);}
    row.setAttribute('role','radiogroup');return {wrap,get:()=>value};
  }
  // Kit stat bar (.stat .bar i) instead of a native progress element.
  function bar(value,max,label){const pct=Math.max(0,Math.min(100,max>0?Math.round(value/max*100):0)),row=node('div',undefined,'stat clans-stat'),track=node('div',undefined,'bar'),fill=node('i');fill.setAttribute('style','width:'+pct+'%');track.append(fill);row.append(track);row.setAttribute('role','progressbar');row.setAttribute('aria-valuemin','0');row.setAttribute('aria-valuemax','100');row.setAttribute('aria-valuenow',String(pct));row.setAttribute('aria-label',label);return row;}
  // Main tab progress (spec B5, CLAN_PROGRESS_ENABLED): missions are progress only; the server sends every number, the client
  // only renders it. null = not loaded yet (labelled placeholder, never a false zero); {error:true} = retry.
  let progressState=null;
  async function loadProgress(){
    if(busy)return;busy=true;tab='progress';progressState=null;const version=generation;render();
    try {const result=await G.Clans.progress();if(version!==generation)return;if(result.disabled){tab='members';progressState=null;render();return;}progressState=result.ok?result:{error:true};render();}
    finally{busy=false;}
  }
  // Records are the server's own-clan read model: no local scoring, unrecorded win categories or invented zeroes.
  let recordsState=null;
  async function loadRecords(){
    if(busy)return;busy=true;tab='records';recordsState=null;const version=generation;render();
    try{const result=await G.Clans.records();if(version!==generation)return;
      if(result.disabled){tab='members';recordsState=null;render();return;}
      recordsState=result.ok?result:{error:true};render();
    }finally{busy=false;}
  }
  function renderRecords(box){
    const content=node('div',undefined,'clans-records');content.id='clans-records-content';box.append(content);
    if(!recordsState){content.append(node('p',t('recordsLoading')));return;}
    if(recordsState.error){content.append(node('p',t('error')),button(t('weeklyRetry'),loadRecords,'btn small'));return;}
    content.append(button(t('refresh'),loadRecords,'btn small'));
    if(!recordsState.records){content.append(node('p',t('recordsUnavailable'),'sub'));return;}
    const kinds=['bestRun','longestRun','highestLevel'],list=node('ul',undefined,'clans-members fr-list');
    for(const kind of kinds){const record=recordsState.records[kind];if(!record)continue;
      const row=node('li',undefined,'fr-row'),info=node('span',undefined,'clans-row-text');row.dataset.record=kind;
      const value=kind==='longestRun'?Math.floor(record.value/60)+':'+String(record.value%60).padStart(2,'0'):String(record.value);
      info.append(node('b',t('record.'+kind)),node('small',record.nick||t('unavailable')));
      const date=new Intl.DateTimeFormat(document.documentElement.lang||'en',{timeZone:'UTC',dateStyle:'medium'}).format(new Date(record.at));
      row.append(info,node('b',value),node('small',date));list.append(row);
    }
    content.append(list.children.length?list:node('p',t('recordsEmpty'),'sub clans-empty'));
  }
  const starText=n=>'\u2605'.repeat(n)+'\u2606'.repeat(Math.max(0,3-n));
  function missionList(rows){
    const list=node('ul',undefined,'clans-members fr-list clans-missions');
    for(const m of rows){const row=node('li',undefined,'fr-row clans-mission');row.dataset.mission=m.id;
      const left=node('span',t('mission.'+m.id));const right=node('b',String(m.value));
      const stars=node('span',m.stars===null?'':starText(m.stars),'clans-stars');stars.setAttribute('aria-label',G.L('clans.progressStarsOf',m.stars===null?0:m.stars,3));
      const next=node('small',m.next===null?(m.stars===3?t('progressDone'):''):G.L('clans.progressNext',m.next),'clans-next');
      row.append(left,stars,right,next);list.append(row);}
    return list;
  }
  function renderProgress(box){
    const content=node('div',undefined,'clans-progress');content.id='clans-progress-content';box.append(content);
    if(!progressState){content.append(node('p',t('progressLoading')));return;}
    if(progressState.error){content.append(node('p',t('error')),button(t('weeklyRetry'),loadProgress,'btn small'));return;}
    const date=time=>new Intl.DateTimeFormat(document.documentElement.lang||'en',{timeZone:'Europe/Madrid',dateStyle:'medium'}).format(new Date(time));
    const top=node('div',undefined,'clans-top');
    top.append(statCard('progressFounded',date(progressState.foundedAt),'clans-stat-card'));
    if(progressState.xp!==null)top.append(statCard('progressXp',progressState.xp,'clans-stat-card'));
    if(progressState.level)top.append(statCard('progressLevel',progressState.level.level,'clans-stat-card'));
    if(progressState.streak!==null)top.append(statCard('progressStreak',progressState.streak,'clans-stat-card'));
    content.append(top);
    const m=progressState.missions;
    if(!m){content.append(node('p',t('progressUnavailable')));return;}
    content.append(node('p',date(progressState.week.startsAt)+' \u2013 '+date(progressState.week.endsAt-1)),node('p',t('weeklyCalendar')),node('p',t('progressStarsInfo'),'sub'));
    if(m.personal){content.append(node('h3',t('progressPersonal')),node('p',G.L('clans.progressStars',m.personalStars===null?0:m.personalStars,9)),missionList(m.personal));}
    else if(m.personalElsewhere)content.append(node('h3',t('progressPersonal')),node('p',t('progressElsewhere'),'sub'));
    content.append(node('h3',t('progressClan')),node('p',G.L('clans.progressStars',m.clanStars===null?0:m.clanStars,9)),missionList(m.clan));
  }
  async function loadWeek(){
    if(busy)return;busy=true;tab='week';weekState=null;const version=generation;render();
    try {const result=await G.Clans.week();if(version!==generation)return;if(result.disabled){reset();return;}weekState=result.ok?result:{error:true};render();}
    finally{busy=false;}
  }
  function renderWeek(box){
    const content=node('div',undefined,'clans-week');content.id='clans-week-content';box.append(content);
    if(!weekState){content.append(node('p',t('weeklyLoading')));return;}
    if(weekState.error){content.append(node('p',t('error')),button(t('weeklyRetry'),loadWeek,'btn small'));return;}
    const date=time=>new Intl.DateTimeFormat(document.documentElement.lang||'en',{timeZone:'Europe/Madrid',dateStyle:'medium'}).format(new Date(time));
    content.append(node('p',date(weekState.startsAt)+' – '+date(weekState.endsAt-1)),node('p',t('weeklyCalendar')));
    if(weekState.pendingReceipts)content.append(node('p',t('weeklySync')),button(t('weeklyRetry'),loadWeek,'btn small'));
    if(weekState.pending||!weekState.own)content.append(node('p',t('weeklyPending')+' '+date(weekState.nextStartsAt)));
    if(weekState.own){const own=weekState.own;
      const summary=node('div',undefined,'panel clans-week-summary'),stats=node('div',undefined,'clans-top');
      stats.append(statCard('weeklyPoints',own.points+'/'+own.goal,'clans-stat-card'),statCard('weeklyRank',own.rank,'clans-stat-card'));
      summary.append(stats,bar(own.percent,100,t('weeklyProgress')));
      if(own.complete)summary.append(node('p',t('weeklyComplete'),'clans-complete'));
      content.append(summary);
      content.append(node('h3',t('weeklyContribution')));const list=node('ul',undefined,'clans-members fr-list');
      for(const member of weekState.roster){const row=node('li',undefined,'fr-row');row.append(node('span',(member.nick||t('unavailable'))+(member.mine?' · '+t('you'):'')),node('b',String(member.points)));list.append(row);}content.append(list);
    }
    content.append(node('h3',t('weeklyBoard')));
    if(!weekState.top.length){content.append(node('p',t('weeklyEmpty')));return;}
    const wrap=node('div',undefined,'clans-table-wrap'),table=node('table',undefined,'on-table');const head=node('tr');['weeklyRank','name','weeklyPoints','weeklyProgress'].forEach((label,i)=>head.append(node('th',t(label),i===0?'rk':i>1?'num':undefined)));const thead=node('thead');thead.append(head);table.append(thead);const body=node('tbody');
    for(const row of weekState.top){const tr=node('tr');if(state.clan&&row.name===state.clan.name)tr.className='mine';[row.rank,row.name,row.points+'/'+row.goal,row.percent+'%'].forEach((value,i)=>tr.append(node('td',String(value),i===0?'rk':i>1?'num':undefined)));body.append(tr);}table.append(body);wrap.append(table);content.append(wrap);
  }

  // A directory search/filter change made while another request runs is remembered and replayed when it settles (latest intent
  // wins); every directory answer is kept with the query that requested it, so results and the Show more cursor never mix queries.
  let directoryWanted=false;
  const sameQuery=(a,b)=>!!a&&!!b&&a.q===b.q&&a.filter===b.filter;
  function replayDirectory(){if(directoryWanted&&!busy&&tab==='directory'&&panel){directoryWanted=false;void loadExtra('directory');}}
  async function loadExtra(key){
    if(busy){if(key==='directory')directoryWanted=true;return;}
    busy=true;tab=key;const version=generation,query={q:directoryQuery.q,filter:directoryQuery.filter};
    if(key==='directory')directoryWanted=false;
    if(key==='expansion')expansionState=null;else directoryState=null;render();
    try {const r=key==='directory'?await G.Clans.directory(query):await G.Clans[key]();if(version!==generation)return;if(r.disabled){reset();return;}
      if(key==='expansion')expansionState=r;else if(sameQuery(query,directoryQuery))directoryState={...r,query};else directoryWanted=true;
      render();
    }finally{busy=false;replayDirectory();}
  }
  function renderExpansion(box){
    const r=expansionState,m=expansionModel(r);
    if(!r){box.append(node('p',t('loading')));return;}
    box.append(button(t('refresh'),()=>loadExtra('expansion'),'btn small ghost clans-refresh'));
    if(!m.ready){box.append(node('p',errorText(r.error)));
      const schedule=state.expansionSchedule;
      if(m.draft&&schedule)for(const [i,price] of schedule.dustPrices.entries()){const row=node('div',undefined,'fr-row clans-invite');row.append(node('span',String(schedule.initialCapacity+i*schedule.capacityStep)+' / '+String(schedule.initialCapacity+(i+1)*schedule.capacityStep)),node('b',t('draft')+': '+price));box.append(row);}
      return;}
    // Kit composition like Members/Week: a stat card for the capacity, one panel for the next step and its pool.
    const top=node('div',undefined,'clans-top');top.append(statCard('capacity',r.capacity+'/'+r.maxCapacity));box.append(top);
    const c=m.campaign,q=c||m.quote;
    if(!q){if(pendingContribution)box.append(node('p',t('pendingPayment')),button(t('retryPayment'),()=>contribute({remaining:Infinity},pendingContribution.amount),'btn gold'));else box.append(node('p',t('maxCapacity'),'sub clans-empty'));return;}
    const step=node('div',undefined,'panel clans-step');step.append(node('b',q.fromCapacity+' / '+q.toCapacity),node('p',t('draft')+': '+q.price),node('p',t(q.poolOnly?'poolOnly':'leaderPay'),'sub'));box.append(step);
    if(m.canOpen&&!pendingContribution)box.append(button(t('openPool'),()=>act('expansion/open',{expectedCapacityRevision:r.capacityRevision,operationKey:operationKey()}),'btn gold'));
    if(c){
      step.append(node('p',t('poolProgress')+': '+c.pooled+'/'+c.price));step.append(bar(c.pooled,c.price,t('poolProgress')));
      const form=node('form',undefined,'clans-form'),amount=field('amount','number');amount.input.min=1;amount.input.max=c.remaining;amount.input.step=1;amount.input.required=true;
      const submit=node('button',t(pendingContribution?'retryPayment':'contribute'),'btn gold');submit.type='submit';if(pendingContribution)amount.input.max=Math.max(c.remaining,pendingContribution.amount);
      if(pendingContribution){amount.input.value=pendingContribution.amount;amount.input.disabled=true;amount.input.dataset.locked='true';}
      form.append(amount.wrap,submit);form.addEventListener('submit',e=>{e.preventDefault();void contribute(c,Number(amount.input.value));});box.append(form);
      if(pendingContribution)box.append(node('p',t('pendingPayment')));
      if(m.canCancel&&!pendingContribution){box.append(node('p',t('cancelNotice')),button(t('cancelPool'),()=>act('expansion/cancel',{campaignId:c.id,expectedRevision:c.revision,operationKey:operationKey()}),'btn danger small'));}
    }
    for(const [key,rows] of [['receipts',r.receipts],['refunds',r.refunds]]){box.append(node('h3',t(key)));if(!rows?.length)box.append(node('p',t('historyEmpty'),'sub clans-empty'));
      for(const row of rows||[]){const line=node('div',undefined,'fr-row clans-invite');line.append(node('span',row.state?t('receipt.'+row.state):''),node('b',String(row.amount)));box.append(line);}}
  }
  async function contribute(c,amount){
    if(busy||!Number.isSafeInteger(amount)||amount<=0||(!pendingContribution&&amount>c.remaining))return;
    busy=true;const version=generation,identity=G.Server.historyKey?.();
    try {
      if(!G.Cloud?.calendarPrepare||(!pendingContribution&&!await G.Cloud.calendarPrepare())){showError('stale-save');return;}
      if(version!==generation||identity!==G.Server.historyKey?.())return;
      if(!pendingContribution){const save=await G.Cloud.api('/api/save');if(version!==generation||identity!==G.Server.historyKey?.())return;
        if(save.status!==200||!Number.isSafeInteger(save.body?.rev)){showError('stale-save');return;}
        pendingContribution={campaignId:c.id,amount,idempotencyKey:operationKey(),expectedSaveRevision:save.body.rev};}
      const result=await G.Clans.act('expansion/contribute',pendingContribution);
      if(version!==generation||identity!==G.Server.historyKey?.())return;
      if(result.disabled){reset();return;}
      // Preserve the exact key/body after an unknown outcome. A definite rejection can start a fresh intent.
      if(result.ok||(result.error&&!['unavailable','stale'].includes(result.error)))pendingContribution=null;
      await G.Cloud.refresh();if(version!==generation)return;
      expansionState=await G.Clans.expansion();if(version!==generation)return;
      const next=await G.Clans.state();if(version!==generation)return;if(next.ok)state=next;
      render();if(!result.ok)showError(result.error);
    }finally{busy=false;}
  }
  // CLAN_BOARD_ENABLED directory: name/tag search (2+ chars, server-side), filter chips with counts, cards, keyset paging.
  async function moreDirectory(){
    if(busy||!directoryState?.next||!sameQuery(directoryState.query,directoryQuery))return;busy=true;const version=generation,query=directoryState.query;
    try{const r=await G.Clans.directory({...query,cursor:directoryState.next});if(version!==generation)return;if(r.disabled){reset();return;}
      if(!sameQuery(query,directoryState?.query)||!sameQuery(query,directoryQuery))return;
      if(r.ok)directoryState={...r,query,clans:[...directoryState.clans,...r.clans]};else showError(r.error);render();}finally{busy=false;replayDirectory();}
  }
  function renderSearch(box){
    const form=node('form',undefined,'clans-form'),q=field('search','search');q.input.maxLength=16;q.input.value=directoryQuery.q;q.input.id='clans-search';
    const submit=node('button',t('searchGo'),'btn small');submit.type='submit';form.append(q.wrap,submit);
    const minimum=G.Clans.feature?.('progress')?field('progressLevel','number'):null;if(minimum){minimum.input.min=1;minimum.input.max=30;minimum.input.step=1;minimum.input.value=directoryQuery.minLevel||1;minimum.input.id='clans-min-level';form.append(minimum.wrap);}
    form.addEventListener('submit',e=>{e.preventDefault();const v=q.input.value.trim();if(v.length===1){showError('search-short');return;}directoryQuery={...directoryQuery,q:v,...(minimum?{minLevel:Number(minimum.input.value)}:{})};void loadExtra('directory');});box.append(form);
    const counts=directoryState?.ok?directoryState.counts:null,row=node('div',undefined,'chips clans-chips');row.setAttribute('role','radiogroup');row.setAttribute('aria-label',t('filter'));
    for(const f of ['all','open','request','free']){const b=node('button',t('filter.'+f)+(counts?' '+counts[f]:''),'chip'+(directoryQuery.filter===f?' on':''));b.type='button';b.dataset.filter=f;b.setAttribute('role','radio');b.setAttribute('aria-checked',String(directoryQuery.filter===f));
      b.addEventListener('click',()=>{directoryQuery={...directoryQuery,filter:f};void loadExtra('directory');});row.append(b);}
    box.append(row);
  }
  function clanCard(clan){
    const card=node('div',undefined,'panel clans-card'),top=node('div',undefined,'fr-row clans-invite'),info=node('span',undefined,'clans-row-text');
    if(clan.level)info.append(node('small',G.L('clans.levelShort',clan.level)));
    info.append(node('b',clan.tag?G.L('clans.tagName',clan.tag,clan.name):clan.name),node('small',clan.members+'/'+clan.capacity+t('separator')+t('mode.'+clan.joinMode)+t('separator')+G.L('clans.cardPoints',clan.points),'st'));top.append(emblem(clan.icon),info);
    if(!state.clan)top.append(clan.full?node('span',t('full'),'chip'):button(t(clan.joinMode==='open'?'enter':'apply'),()=>act(clan.joinMode==='open'?'enter':'apply',{clan:clan.id}),'btn small'));card.append(top);
    if(clan.description)card.append(node('p',clan.description,'sub'));
    const req=node('div',undefined,'chips clans-req');
    if(clan.reqLevel)req.append(node('span',G.L('clans.reqLevel',clan.reqLevel),'chip'));if(clan.reqWins)req.append(node('span',G.L('clans.reqWins',clan.reqWins),'chip'));
    if(!clan.reqLevel&&!clan.reqWins)req.append(node('span',t('filter.free'),'chip'));card.append(req);return card;
  }
  // CLAN_FOUNDING_V2_ENABLED: the server debits the founding dust from the cloud save in the same batch as the new clan.
  // Same intent rules as a piggy-bank payment: an unknown outcome keeps the exact key and body for the retry.
  let pendingFounding=null;
  async function found(name,icon,tag='',description=''){
    if(busy)return;busy=true;const version=generation,identity=G.Server.historyKey?.();
    try{
      if(!G.Cloud?.calendarPrepare||(!pendingFounding&&!await G.Cloud.calendarPrepare())){showError('stale-save');return;}
      if(version!==generation||identity!==G.Server.historyKey?.())return;
      if(!pendingFounding||pendingFounding.name!==name||pendingFounding.icon!==icon||pendingFounding.tag!==tag||pendingFounding.description!==description){const save=await G.Cloud.api('/api/save');if(version!==generation||identity!==G.Server.historyKey?.())return;
        if(save.status!==200||!Number.isSafeInteger(save.body?.rev)){showError('stale-save');return;}
        pendingFounding={name,icon,tag,description,operationKey:operationKey(),expectedSaveRevision:save.body.rev};}
      const r=await G.Clans.act('create',pendingFounding);
      if(version!==generation||identity!==G.Server.historyKey?.())return;
      if(r.disabled){reset();return;}
      if(r.ok||(r.error&&!['unavailable','stale'].includes(r.error)))pendingFounding=null;
      await G.Cloud.refresh();if(version!==generation)return;
      const next=await G.Clans.state();if(version!==generation)return;if(next.ok)state=next;
      render();if(!r.ok)showError(r.error);
    }finally{busy=false;}
  }
  function renderDirectory(box){
    if(G.Clans.feature?.('board')){
      renderSearch(box);
      if(!directoryState){box.append(node('p',t('loading')));return;}
      if(!directoryState.ok){box.append(node('p',errorText(directoryState.error)),button(t('refresh'),()=>loadExtra('directory'),'btn small'));return;}
      if(!directoryState.clans?.length)box.append(node('p',t(directoryQuery.q?'searchEmpty':'directoryEmpty'),'sub clans-empty'));
      for(const clan of directoryState.clans||[])box.append(clanCard(clan));
      if(directoryState.next)box.append(button(t('more'),moreDirectory,'btn small'));
      return;
    }
    // Disabled while the directory request is in flight (directoryState null); enabled again on its answer, success or error (the retry).
    const refresh=button(t('refresh'),()=>loadExtra('directory'),'btn small ghost clans-refresh');refresh.disabled=!directoryState;box.append(refresh);
    if(!directoryState){box.append(node('p',t('loading')));return;}
    if(!directoryState.ok){box.append(node('p',errorText(directoryState.error)));return;}
    // The server lists only open/request clans and may answer an empty list: say so instead of leaving a bare Refresh.
    if(!directoryState.clans?.length){box.append(node('p',t('directoryEmpty'),'sub clans-empty'));return;}
    for(const clan of directoryState.clans){const row=node('div',undefined,'fr-row clans-invite'),info=node('span',undefined,'clans-row-text');
      info.append(node('b',clan.name),node('small',clan.members+'/'+clan.capacity+t('separator')+t('mode.'+clan.joinMode),'st'));row.append(emblem(clan.icon),info);
      if(!state.clan&&!clan.full)row.append(button(t(clan.joinMode==='open'?'enter':'apply'),()=>act(clan.joinMode==='open'?'enter':'apply',{clan:clan.id}),'btn small'));box.append(row);}
  }
  // CLAN_MEMBERS_V2_ENABLED Members tab: sort (points / joined / name), nick search, role badges, leader officer toggle.
  const roleOf=m=>m.leader?'leader':m.officer?'officer':'member';
  const ROLE_ORDER={leader:0,officer:1,member:2};
  function sortedMembers(members,sort,filter){
    const q=String(filter||'').trim().toLowerCase();
    const list=members.filter(m=>!q||String(m.nick||'').toLowerCase().includes(q));
    const by={points:(a,b)=>(b.points-a.points)||(a.joinedAt-b.joinedAt),joined:(a,b)=>(a.joinedAt-b.joinedAt),
      name:(a,b)=>String(a.nick||'').localeCompare(String(b.nick||'')),role:(a,b)=>(ROLE_ORDER[roleOf(a)]-ROLE_ORDER[roleOf(b)])||(b.points-a.points)}[sort]||(()=>0);
    return list.slice().sort(by);
  }
  function renderMemberTools(box){
    const row=node('div',undefined,'chips clans-chips clans-member-sort');row.setAttribute('role','radiogroup');row.setAttribute('aria-label',t('sortBy'));
    for(const k of ['points','role','joined','name']){const b=node('button',t('sort.'+k),'chip'+(memberSort===k?' on':''));b.type='button';b.dataset.sort=k;b.setAttribute('role','radio');b.setAttribute('aria-checked',String(memberSort===k));
      b.addEventListener('click',()=>{memberSort=k;render();});row.append(b);}
    const q=field('memberSearch','search');q.input.maxLength=16;q.input.value=memberFilter;q.input.id='clans-member-search';
    q.input.addEventListener('input',()=>{memberFilter=q.input.value;const list=panel?.querySelector('.clans-members');if(list){list.textContent='';renderMembersV2(list,state.clan);}});
    box.append(row,q.wrap);
  }
  function renderMembersV2(list,clan){
    const shown=sortedMembers(clan.members,memberSort,memberFilter);
    if(!shown.length){list.append(node('li',t('memberSearchEmpty'),'sub clans-empty'));return;}
    for(const member of shown){const row=node('li',undefined,'fr-row'),info=node('span',undefined,'clans-row-text');
      info.append(node('b',(member.nick||t('unavailable'))+(member.mine?' · '+t('you'):'')),node('small',t('role.'+roleOf(member))+t('separator')+G.L('clans.cardPoints',member.points),'st'));row.append(info);
      if(clan.leader&&!member.mine&&member.nick){row.append(button(t(member.officer?'officerOff':'officerOn'),()=>act('officer',{nick:member.nick,on:!member.officer}),'btn small'),
        button(t('kick'),()=>act('kick',{nick:member.nick}),'btn small danger'),button(t('transfer'),()=>act('transfer',{nick:member.nick,revision:clan.revision}),'btn small'));}
      list.append(row);}
  }
  // B4/S4: only the leader with server-returned identity fields can edit. Save goes through the existing real route;
  // an error keeps the draft in the current form, and a confirmed save reloads canonical server values.
  function renderIdentity(box,clan){
    if(!clan.leader||!G.Clans.feature?.('founding')||clan.tag===undefined||clan.description===undefined)return;
    if(!editingIdentity){const edit=button(t('identityEdit'),()=>{if(busy)return;editingIdentity=true;render();},'btn small');edit.id='clans-identity-edit';box.append(edit);return;}
    const card=node('div',undefined,'panel'),form=node('form',undefined,'clans-form'),tag=field('tag'),description=field('descriptionField');
    form.id='clans-identity-form';tag.input.id='clans-identity-tag';tag.input.value=clan.tag||'';tag.input.maxLength=5;tag.input.pattern='[A-Za-z0-9]{3,5}';
    description.input.id='clans-identity-description';description.input.value=clan.description||'';description.input.maxLength=120;
    const save=node('button',t('identitySave'),'btn small');save.type='submit';
    const cancel=button(t('identityCancel'),()=>{if(busy)return;editingIdentity=false;render();},'btn small ghost');cancel.id='clans-identity-cancel';
    form.append(tag.wrap,description.wrap,save,cancel);form.addEventListener('submit',e=>{e.preventDefault();void act('identity',{tag:tag.input.value.trim(),description:description.input.value});});card.append(form);box.append(card);
  }
  function renderManagement(box,clan){
    renderIdentity(box,clan);
    if(clan.joinMode===undefined)return;
    if(clan.leader){const card=node('div',undefined,'panel clans-mode-card'),f=node('form',undefined,'clans-form'),mode=chips('joinMode',['open','request','closed'],clan.joinMode,v=>t('mode.'+v));
      const submit=node('button',t('saveMode'),'btn small');submit.type='submit';f.append(mode.wrap,submit);f.addEventListener('submit',e=>{e.preventDefault();act('mode',{mode:mode.get()});});card.append(f,node('p',t('modeNotice'),'sub'));box.append(card);}
    if(clan.leader||clan.officer){box.append(node('h3',t('requests')));if(!clan.requests?.length)box.append(node('p',t('noRequests')));
      for(const request of clan.requests||[]){const row=node('div',undefined,'fr-row clans-invite');row.append(node('span',request.nick||t('unavailable')),button(t('approve'),()=>act('approve',{id:request.id}),'btn small'),button(t('reject'),()=>act('reject',{id:request.id}),'btn small danger'));box.append(row);}}
  }
  // View-only hide for the panel switcher: no generation bump, so an in-flight create/join still applies its result to state.
  function hideView(){if(!panel)return;panel.remove();panel=null;hiddenView=true;}
  function render(){
    if(hiddenView)return;
    css();const wasOpen=!!panel;if(!wasOpen&&G.PanelSwitch&&G.PanelSwitch.enter('clans',openTicket)===false)return;   // a newer tap on another panel won: this open only keeps its data
    panel?.remove();panel=node('section',undefined,'scr dim clans-dialog');panel.id='clans-dialog';panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-labelledby','clans-title');
    const box=node('div',undefined,'box clans-box');panel.append(box);const title=node('h2',state.clan?(state.clan.tag?G.L('clans.tagName',state.clan.tag,state.clan.name):state.clan.name):t('title'));title.id='clans-title';
    const back=button(t('close'),close,'btn small ghost');back.id='clans-close';back.dataset.close='';const head=node('div',undefined,'row between clans-header'),identity=node('div',undefined,'on-prof-head clans-identity');
    if(state.clan){const name=node('div');name.append(node('small',t('title')),title);if(state.level)name.append(node('small',G.L('clans.levelShort',state.level)));if(state.clan.description)name.append(node('small',state.clan.description));identity.append(emblem(state.clan.icon),name);}else identity.append(title);
    head.append(identity);if(G.Clans.feature?.('board')&&G.ClansBoard){const how=button(t('howShort'),()=>G.ClansBoard.howItWorks(),'btn small ghost');how.id='clans-how-open';head.append(how);}head.append(back);box.append(head);
    const tabs=node('div',undefined,'gen-tabs clans-tabs');tabs.setAttribute('role','tablist');
    for(const key of ['members',...(state.clan&&G.Clans.feature?.('progress')?['progress']:[]),...(state.clan&&G.Clans.feature?.('records')?['records']:[]),'week',...(state.clan?['expansion']:['directory'])]){const item=button(undefined,()=>{if(busy)return;if(key==='records')void loadRecords();else if(key==='progress')void loadProgress();else if(key==='week')void loadWeek();else if(key==='expansion'||key==='directory')void loadExtra(key);else{tab='members';render();}},'gen-tab'+(key===tab?' on':''));item.append(node('b',t(key==='week'?'weeklyTab':key==='expansion'?'expansionTab':key==='progress'?'progressTab':key==='records'?'recordsTab':key)));item.id='clans-tab-'+key;item.setAttribute('role','tab');item.setAttribute('aria-selected',String(key===tab));tabs.append(item);}box.append(tabs);
    const frame=box,content=node('div',undefined,'clans-body');frame.append(content);
    const status=node('p','');status.setAttribute('role','status');content.append(status);
    if(tab==='records')renderRecords(content);else if(tab==='progress')renderProgress(content);else if(tab==='week')renderWeek(content);else if(tab==='expansion')renderExpansion(content);else if(tab==='directory')renderDirectory(content);else{
    if(!state.clan){
      const form=node('form',undefined,'clans-form clans-create');const name=field('name');name.input.maxLength=16;name.input.required=true;name.input.minLength=3;
      const icon=chips('icon',emblems,emblems[0],v=>t('emblem.'+v),'emblem');form.append(name.wrap,icon.wrap);const submit=node('button',t('create'),'btn gold');submit.type='submit';form.append(submit);
      const f=G.Clans.feature?.('founding')&&state.founding;
      // Identity (spec B4): optional tag (3-5 letters/digits) and description; the server validates both.
      const tag=f?field('tag'):null,desc=f?field('descriptionField'):null;
      if(f){tag.input.maxLength=5;tag.input.pattern='[A-Za-z0-9]{3,5}';desc.input.maxLength=120;form.insertBefore(desc.wrap,submit);form.insertBefore(tag.wrap,desc.wrap);}
      if(f){const req=node('div',undefined,'panel clans-founding');
        req.append(node('p',G.L('clans.foundingCost',f.cost,f.dust===null?'—':f.dust)),node('p',G.L('clans.foundingDays',f.days,f.daysNeeded)),node('p',G.L('clans.foundingWinsLater',f.wins&&f.wins.have||0,f.wins&&f.wins.needed||0)));content.append(req);}
      form.addEventListener('submit',e=>{e.preventDefault();if(f)void found(name.input.value,icon.get(),tag.input.value.trim(),desc.input.value);else act('create',{name:name.input.value,icon:icon.get()});});content.append(form);
    }else{
      const clan=state.clan;const top=node('div',undefined,'clans-top');
      top.append(statCard('members',clan.members.length+'/'+state.max));
      if(clan.joinMode!==undefined)top.append(statCard('joinMode',t('mode.'+clan.joinMode)));
      content.append(top);renderManagement(content,clan);
      const v2=G.Clans.feature?.('members')&&clan.members.some(m=>m.points!==undefined);
      if(v2)renderMemberTools(content);
      const list=node('ul',undefined,'clans-members fr-list');
      if(v2)renderMembersV2(list,clan);else
      for(const member of clan.members){const row=node('li',undefined,'fr-row');row.append(node('span',(member.nick||t('unavailable'))+(member.leader?' · '+t('leader'):'')+(member.mine?' · '+t('you'):'')));
        if(clan.leader&&!member.mine&&member.nick){row.append(button(t('kick'),()=>act('kick',{nick:member.nick}),'btn small danger'),button(t('transfer'),()=>act('transfer',{nick:member.nick,revision:clan.revision}),'btn small'));}list.append(row);}
      content.append(list);
      if(clan.leader){const form=node('form',undefined,'clans-form');const nick=field('nickname');nick.input.maxLength=16;nick.input.required=true;form.append(nick.wrap);const submit=node('button',t('invite'),'btn gold');submit.type='submit';form.append(submit);form.addEventListener('submit',e=>{e.preventDefault();act('invite',{nick:nick.input.value});});content.append(form);
        if(clan.outgoing.length){content.append(node('h3',t('outgoing')));for(const invite of clan.outgoing){const row=node('div',undefined,'fr-row clans-invite');row.append(node('span',invite.nick||t('unavailable')));content.append(row);}}}
      content.append(button(t('leave'),()=>act('leave',{}),'btn danger'));if(clan.leader&&clan.members.length>1)content.append(node('p',t('transferFirst')));
    }
    content.append(node('h3',t('incoming')));if(!state.incoming.length)content.append(node('p',t('empty')));
    for(const invite of state.incoming){const row=node('div',undefined,'fr-row clans-invite');row.append(node('span',invite.name));if(!state.clan)row.append(button(t('accept'),()=>act('accept',{id:invite.id}),'btn small'));row.append(button(t('decline'),()=>act('decline',{id:invite.id}),'btn small'));content.append(row);}
    }
    panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}else if(e.key==='Tab'){const all=[...panel.querySelectorAll('button,input,select')].filter(e=>!e.disabled);if(!all.length)return;const first=all[0],last=all[all.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
    document.body.append(panel);if(!wasOpen)back.focus();else panel.querySelector('#clans-tab-'+tab)?.focus();
  }
  async function discover(open=false){
    if(open)openTicket=G.PanelSwitch?.begin?.();   // last tap wins; an open already in flight adopts this newer ticket
    // Reopen after a view-only hide while a request is still running: show the state we have; the request applies when it settles.
    if(open&&hiddenView&&state&&busy){hiddenView=false;render();return;}
    // A Clans open requested while the background discovery request is still in flight is remembered, not dropped: it opens when that request settles.
    if(open&&busy&&discovering){pendingOpen=true;markLoading(discoverOwner);return;}
    if(busy)return;if(open)hiddenView=false;if(!G.Server?.on){reset();return;}busy=true;discovering=true;const version=++generation;discoverOwner=version;if(open)markLoading(version);
    try {const r=await G.Clans.state();if(version!==generation)return;
      // A transient failure keeps the entry and shows the dictionary error on a live panel; only a real loss of access resets.
      if(!r.ok&&!r.disabled&&r.error==='stale')return;
      if(nickOnly(r)){state=null;const shown=lockTile();   // a newer tap on another panel wins: the delayed answer only locks the tile, it never opens the nickname field over that navigation
        if(shown&&(open||pendingOpen)&&G.PanelSwitch?.enter?.('clans',openTicket)!==false)openNick();return;}
      if(!r.ok&&!r.disabled&&state&&entry&&r.error!=='signed-out'&&![401,403,404].includes(r.status)){if(open||pendingOpen){hiddenView=false;render();showError();}return;}
      if(!r.ok||!r.enabled){reset();return;}
      state=r;answeredAt=Date.now();
      if(entry&&(locked||entry.dataset.locked==='1'))tile();   // eligible now (nickname claimed): tile() clears the locked mark and restores the normal subtitle
      if(!entry){entry=tile();if(!entry)return;}
      if(open||pendingOpen){hiddenView=false;render();}   // render() asks PanelSwitch.enter with the latest ticket: a newer tap on another panel wins
    }finally{clearLoading(version);if(discoverOwner===version){busy=false;discovering=false;pendingOpen=false;discoverOwner=0;}}   // only the request that owns the shared flags clears them: an older request settling after a reset must not erase a newer session's pending open
  }
  // Only the owner-aware cache (it has watch()) may vouch for a tile: an older cached unowned module (v1, no identity) answers true for any account.
  function cacheShows(){return typeof G.MenuTileCache?.watch==='function'&&G.MenuTileCache.cachedVisible('clans')===true;}
  function hideCacheTile(){const e=document.getElementById('clans-entry');if(e){e.hidden=true;e.style.display='none';}}
  function init(){if(installed)return;installed=true;
    // Rediscover on account changes and visible-menu interactions; never poll or mutate saves.
    G.Clans.onAccessLost?.(reset);
    document.addEventListener('click',e=>{if(e.target.closest('#clans-entry'))return;const menu=e.target.closest('#scr-menu');if(menu&&!menu.classList.contains('hidden')){
      // A confirmed answer is fresh for a short while: taps on other menu tiles must not each start another /api/clans GET.
      if(state&&entry&&Date.now()-answeredAt<20000)return;
      void discover();}});
    const identity=G.MenuTileCache?.watch?.();
    G.Server?.listen?.(()=>{
      // A server event is not a new identity: only a flip of the signed-in state or another account resets. Every other event (the answers of
      // /api/me, cloud status changes) used to reset here, which made the in-flight clans answer stale and started another request.
      const changed=identity?identity():true;
      if(changed)reset(G.Server.on===true);
      // The signed-in answer is in (G.Server.historyKey() is known now): show the cached tile at once, before the clans request settles.
      if(G.Server.on&&cacheShows())tile();
      // Negative reconciliation: the answer says this account does not own the cached tile (account B on A's save line) and no confirmed
      // answer of its own is in yet: hide the cache-only tile until B's own clans answer shows it.
      else if(!entry)hideCacheTile();   // fail closed: no confirmed answer of its own and the cache does not vouch for this owner (B, unknown or unusable identity)
      if(G.Server.on&&(changed||!entry))void discover();});
    // First paint: the tile the last answer showed is shown again at once; discover() confirms or hides it.
    if(G.Server?.on&&cacheShows())tile();
    // Another tab changed the account or its cached tiles: a tile shown only by the cache (no confirmed answer yet) is hidden again.
    G.MenuTileCache?.onChange?.(()=>{if(!entry&&!cacheShows())hideCacheTile();});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
  G.PanelSwitch?.register('clans',{isOpen:()=>!!panel,hide:hideView});
  // Leaderboard "Find a clan" bar: opens the Clans window on the directory tab (no clan) once the state is known.
  async function openDirectory(){if(!state){await discover(true);}else if(!panel){hiddenView=false;render();}if(state&&!state.clan&&panel)void loadExtra('directory');}
  // T039 profile showcase: the clan badge on a player's profile opens THAT clan (target = the displayed {id, name, tag}). Answers
  // true (opened), false (cannot be opened here: the caller keeps the profile and shows its note) or null (nothing to report: a repeat
  // click while a Clans request runs, or the player opened another panel meanwhile). The viewer's own clan (names are unique among
  // clans): its panel. A viewer without a clan: one directory search; if that answer lists the same clan id, exactly that answer is
  // what the directory tab shows. A viewer in another clan: false (no view of other clans).
  // One shape for both branches: (a) a click while busy is a no-op that touches no ticket; (b) the click takes the lock with its own
  // token; (c) then a fresh PanelSwitch ticket (last tap wins); (d) awaits; (e) a reset/close (generation) or a lost token makes it a
  // stale no-op, and a newer tap on another panel makes PanelSwitch refuse the open; (f) only the token's owner releases the lock.
  // A directory load asked for meanwhile only marks itself wanted; a shown verified answer clears that mark (no replay replaces it).
  // options.stillWanted(): checked after every await and right before the panel renders; false = the badge's source is gone (null).
  let badgeOwner=null;
  async function openClan(target,{stillWanted=null}={}){
    if(!target||typeof target.id!=='string'||!target.id||typeof target.name!=='string'||!target.name)return false;
    if(busy)return null;
    const token={},version=generation;busy=true;badgeOwner=token;
    const ticket=G.PanelSwitch?.begin?.();
    const live=()=>version===generation&&badgeOwner===token;
    let shown=false,searched=false;
    try{
      const now=state||await G.Clans.state();if(!live())return null;
      if(!now||!now.ok||!now.enabled)return false;
      let query=null,found=null;
      if(now.clan){if(String(now.clan.name).toLowerCase()!==target.name.toLowerCase())return false;}
      else{
        query={q:String(target.tag||target.name).slice(0,16),filter:'all'};found=await G.Clans.directory(query);if(!live())return null;
        if(!found||!found.ok||!Array.isArray(found.clans)||!found.clans.some(c=>c&&c.id===target.id))return false;
        searched=true;
      }
      if(!state){state=now;answeredAt=Date.now();}
      if(!!state.clan!==!!now.clan)return false;
      // The caller's source (the profile that showed the badge) must still be the one on screen: otherwise nothing opens.
      if(typeof stillWanted==='function'&&stillWanted()!==true)return null;
      const wasOpen=!!panel;openTicket=ticket;
      if(searched){directoryQuery=query;directoryState={...found,query};tab='directory';}else if(tab==='directory')tab='members';
      hiddenView=false;render();
      if(!wasOpen&&!panel)return null;   // PanelSwitch refused: another panel was opened after this click
      shown=!!panel&&(!searched||(directoryState?.query===query&&directoryState.clans.some(c=>c&&c.id===target.id)));
      return shown;
    }finally{if(badgeOwner===token){badgeOwner=null;busy=false;if(shown&&searched)directoryWanted=false;replayDirectory();}}
  }
  return {init,discover,close,reset,emblems,emblem,openDirectory,openClan,expansionModel,errorText,sortedMembers};
})();
