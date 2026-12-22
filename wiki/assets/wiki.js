(()=>{const d=document,IX=window.WIKI_INDEX||[];
const box=d.querySelector('.search'),inp=box.querySelector('input'),ul=box.querySelector('ul');box.hidden=false;let hits=[],sel=0;
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const draw=()=>{ul.replaceChildren(...(hits.length?hits.map((h,i)=>{const li=d.createElement('li'),a=d.createElement('a'),s=d.createElement('span');a.href=h[1];if(i===sel)a.className='sel';a.textContent=h[0];s.textContent=h[2];a.append(s);li.append(a);return li}):[Object.assign(d.createElement('li'),{className:'none',textContent:'No pages found'})]));ul.classList.add('open')};
inp.addEventListener('input',()=>{const q=norm(inp.value.trim());if(!q){ul.classList.remove('open');return}const w=q.split(/\s+/);
hits=IX.filter(x=>{const t=norm(x[0]+' '+(x[3]||''));return w.every(v=>t.includes(v))}).sort((a,b)=>(norm(b[0]).startsWith(q)-norm(a[0]).startsWith(q))||(a[2]==='Section')-(b[2]==='Section')).slice(0,9);sel=0;draw()});
inp.addEventListener('keydown',e=>{if(!ul.classList.contains('open'))return;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();sel=(sel+(e.key==='ArrowDown'?1:hits.length-1))%Math.max(hits.length,1);draw()}
else if(e.key==='Enter'&&hits[sel]){location.href=hits[sel][1]}else if(e.key==='Escape'){ul.classList.remove('open');inp.blur()}});
d.addEventListener('click',e=>{if(!box.contains(e.target))ul.classList.remove('open')});
d.addEventListener('keydown',e=>{if(e.key==='/'&&d.activeElement!==inp&&!/INPUT|TEXTAREA/.test(d.activeElement.tagName)){e.preventDefault();inp.focus()}});
const key=c=>{const s=(c.dataset.sort??c.textContent).trim(),n=s.replace(/[#,%+×x\s]/g,'');return n!==''&&!isNaN(n)?[0,+n]:[1,s.toLowerCase()]};
d.querySelectorAll('table.sortable').forEach(t=>t.querySelectorAll('thead th').forEach((th,i)=>{th.tabIndex=0;const go=()=>{const asc=th.getAttribute('aria-sort')!=='ascending';
t.querySelectorAll('thead th').forEach(h=>h.removeAttribute('aria-sort'));th.setAttribute('aria-sort',asc?'ascending':'descending');const tb=t.tBodies[0];
[...tb.rows].sort((a,b)=>{const x=key(a.cells[i]),y=key(b.cells[i]);return (x[0]-y[0]||(x[1]>y[1]?1:x[1]<y[1]?-1:0))*(asc?1:-1)}).forEach(r=>tb.appendChild(r))};
th.addEventListener('click',go);th.addEventListener('keydown',e=>{if(e.key==='Enter')go()})}));
d.querySelectorAll('.scroll').forEach(s=>{const m=()=>s.classList.toggle('more',s.scrollWidth>s.clientWidth+1);m();addEventListener('resize',m)});
const f=d.querySelector('.filter');if(f){f.hidden=false;const q=f.querySelector('input'),bs=f.querySelectorAll('.tabs button'),rows=d.querySelectorAll('.filterable [data-tags]'),cnt=f.querySelector('.count');let tab='all';
const run=()=>{const v=norm(q.value.trim());let n=0;rows.forEach(r=>{const ok=(tab==='all'||r.dataset.tags.split(' ').includes(tab))&&(!v||norm(r.textContent).includes(v));r.hidden=!ok;n+=ok});cnt.textContent=n+' of '+rows.length+' '+f.dataset.noun};
q.addEventListener('input',run);bs.forEach(b=>b.addEventListener('click',()=>{tab=b.dataset.tab;bs.forEach(x=>x.setAttribute('aria-pressed',x===b));run()}));run()}})();
