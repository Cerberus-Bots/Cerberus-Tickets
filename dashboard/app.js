'use strict';
const $=id=>document.getElementById(id);
let code=new URLSearchParams(location.hash.slice(1)).get('pair');
if(location.hash)history.replaceState(null,'',location.pathname);
let csrf=null,busy=false,snapshot=null,selection=null;
const date=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
const defaults={title:'Cerberus Tickets',intro:'',topics:['General support','Report an issue','Moderation appeal','Billing or account support'],questions:[],limit:1,cooldown:30,priority:'normal',requiredRole:null,mode:'menu',claimLimit:0,opens:0,closes:0,snippets:[]};
function notice(text){$('notice').textContent=text;}
async function api(path,body){
  const opts={credentials:'same-origin',cache:'no-store'};
  if(body!==undefined)Object.assign(opts,{method:'POST',headers:{'Content-Type':'application/json',...(csrf?{'X-CT-CSRF':csrf}:{})},body:JSON.stringify(body)});
  const r=await fetch('/dashboard/api/'+path,opts),result=await r.json();
  if(!r.ok)throw Object.assign(Error(result.error||'Request failed.'),{status:r.status});return result;
}
function view(id){
  for(const el of document.querySelectorAll('.view'))el.hidden=el.id!==id;
  for(const b of document.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String(b.dataset.view===id));
}
function reset(){
  csrf=null;snapshot=null;selection=null;if($('ticket-dialog').open)$('ticket-dialog').close();$('reason').value='';
  $('workspace').hidden=true;$('logout').hidden=true;$('signin').hidden=false;
  $('title').textContent='Support operations';$('tickets').replaceChildren();$('staff-rows').replaceChildren();
  $('panel-link').hidden=true;$('panel-link').removeAttribute('href');
  for(const id of ['staff','channel','category','log','required-role','pick-panel'])$(id).replaceChildren();
  $('settings').reset();$('search').value='';view('overview');
}
function choices(id,items,current,empty,prefix=''){
  $(id).replaceChildren(new Option(empty,''),...items.map(item=>new Option(prefix+item.name,item.id)));
  $(id).value=items.some(i=>i.id===current)?current:'';
}
const lines=id=>$(id).value.split('\n').map(v=>v.trim()).filter(Boolean);
function policy(){
  return {title:$('panel-title').value,intro:$('intro').value,topics:lines('topics'),questions:lines('questions'),limit:Number($('limit').value),cooldown:Number($('cooldown').value),priority:$('priority').value,requiredRole:$('required-role').value||null,mode:$('mode').value,claimLimit:Number($('claim-limit').value),opens:Number($('opens').value),closes:Number($('closes').value),snippets:lines('snippets')};
}
function preview(){
  const p=policy();
  $('preview-title').textContent=p.title||defaults.title;
  $('preview-intro').textContent=p.intro||'Need a hand? Choose a topic below.';
  $('preview-topics').className='preview-topics '+p.mode;
  $('preview-topics').replaceChildren(...p.topics.slice(0,10).map(label=>{const item=document.createElement('span');item.textContent=label;return item;}));
  $('preview-questions').replaceChildren(...['How can we help?',...p.questions.slice(0,4)].map(label=>{const item=document.createElement('li');item.textContent=label;return item;}));
}
function loadPanel(slug){
  if(!snapshot)return;
  const row=(snapshot.panels||[]).find(p=>p.slug===slug)|| (slug==='default'?snapshot.settings:null)||{};
  const p={...defaults,...(row.policy||{})};
  $('slug').value=slug;$('panel-title').value=p.title;$('intro').value=p.intro;
  $('topics').value=p.topics.join('\n');$('questions').value=p.questions.join('\n');
  $('claim-limit').value=p.claimLimit;$('snippets').value=p.snippets.join('\n');
  for(const id of ['limit','cooldown','priority','mode','opens','closes'])$(id).value=p[id];
  choices('staff',snapshot.roles,row.staff,'Choose a role','@');choices('required-role',snapshot.roles,p.requiredRole,'No role requirement','@');
  choices('channel',snapshot.textChannels,row.channel,'Choose a channel','#');choices('category',snapshot.categories,row.category,'No category');choices('log',snapshot.textChannels,row.log,'Do not store transcripts','#');
  $('panel-link').hidden=true;preview();
}
function cell(row,value){
  const td=document.createElement('td');td.textContent=value;row.append(td);return td;
}
function renderTickets(){
  if(!snapshot)return;
  const search=$('search').value.trim().toLowerCase(),status=$('status').value,priority=$('priority-filter').value;
  const filtered=snapshot.tickets.filter(t=>{
    const state=t.archived?'archived':t.claimed?'claimed':'unclaimed';
    return (!search||('#'+t.number+' '+t.topic+' '+t.panel).toLowerCase().includes(search))&&(!status||(status==='open'?!t.archived:status===state))&&(!priority||priority===t.priority);
  });
  $('list-caption').textContent=filtered.length+' of '+snapshot.tickets.length+' loaded tickets · latest 100 records';
  $('tickets').replaceChildren(...filtered.map(t=>{
    const row=document.createElement('tr');
    cell(row,'#'+t.number);cell(row,t.topic+' / '+(t.panel||'default'));const p=cell(row,t.priority||'normal');p.dataset.priority=t.priority||'normal';
    cell(row,t.transition?'Recovery needed':t.archived?'Archived':t.claimed?'Assigned':'Unassigned');cell(row,date.format(t.openedAt));
    const linkCell=cell(row,'');if(t.url&&/^https:\/\/discord\.com\/channels\/\d{17,20}\/\d{17,20}$/.test(t.url)){const link=document.createElement('a');link.href=t.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Open ↗';linkCell.append(link);}
    if(/^\d{17,20}$/.test(t.channel||'')){
      const action=t.transition||(t.archived?'reopen':'archive');
      const btn=document.createElement('button');btn.type='button';btn.className='table-action';btn.textContent=t.transition?'Retry '+action:action==='archive'?'Archive':'Reopen';
      btn.addEventListener('click',()=>openTicketDialog(t,action));linkCell.append(btn);
    }
    return row;
  }));
}
function openTicketDialog(t,action){
  selection={channel:t.channel,action};$('dialog-title').textContent=(action==='archive'?'Archive':'Reopen')+' ticket #'+t.number;
  $('dialog-detail').textContent=action==='archive'?'Hide this ticket from the opener and invited guests. Messages are preserved; staff and administrators retain access.':'Restore access for the original opener and invited guests.';
  $('reason-label').hidden=action!=='archive';$('reason').required=action==='archive';$('reason').value='';
  $('confirm-action').textContent=action==='archive'?'Archive ticket':'Reopen ticket';$('ticket-dialog').showModal();
}
async function load(preserve=false){
  const state=await api('state');snapshot=state;csrf=state.csrf;
  $('title').textContent=state.guild.name;
  for(const [name,key] of Object.entries({'open-count':'open','claimed-count':'claimed','urgent-count':'urgent','archived-count':'archived'}))$(name).textContent=state.counts[key]??0;
  const a=state.analytics||{};
  $('resolved').textContent=a.resolved??0;$('weekly').textContent=a.week??0;$('monthly').textContent=a.month??0;
  $('rating').textContent=a.averageRating==null?'—':a.averageRating+'/5';$('rating-caption').textContent=a.rated?a.rated+' ratings':'No ratings yet';
  $('staff-rows').replaceChildren(...(a.staff||[]).map(s=>{
    const row=document.createElement('tr');cell(row,'@'+(s.name||s.id));cell(row,s.assigned);cell(row,s.resolved);cell(row,s.averageClaimMinutes==null?'—':s.averageClaimMinutes+' min');cell(row,s.averageRating==null?'—':s.averageRating+'/5 ('+s.rated+')');return row;
  }));
  const slugs=[...new Set(['default',...(state.panels||[]).map(p=>p.slug)])];
  choices('pick-panel',slugs.map(id=>({id,name:id})),$('slug').value,'New panel…');
  if(!preserve)loadPanel('default');
  renderTickets();
  $('workspace').hidden=false;$('logout').hidden=false;$('signin').hidden=true;
}
async function doWork(fn){
  if(busy)return;busy=true;
  for(const id of ['publish','pair','refresh','logout'])$(id).disabled=true;
  try{await fn();}catch(e){if(e.status===401||e.status===403)reset();notice(e.status?e.message:'Could not connect. Try again.');}
  finally{busy=false;for(const id of ['publish','pair','refresh','logout'])$(id).disabled=false;}
}
$('settings').addEventListener('submit',e=>{
  e.preventDefault();doWork(async()=>{
    const values=new FormData($('settings')),slug=values.get('slug');
    notice('Publishing panel…');
    const result=await api('publish',{slug,staff:values.get('staff'),channel:values.get('channel'),category:values.get('category')||null,log:values.get('log')||null,policy:policy()});
    await load(true);
    if(/^https:\/\/discord\.com\/channels\/\d{17,20}\/\d{17,20}\/\d{17,20}$/.test(result.url)){$('panel-link').href=result.url;$('panel-link').hidden=false;}
    notice('Panel '+slug+' published. Other panels and existing tickets were unchanged.');
  });
});
$('cancel-action').addEventListener('click',()=>{$('ticket-dialog').close();selection=null;$('reason').value='';});
$('ticket-action').addEventListener('submit',e=>{
  e.preventDefault();if(!selection)return;
  const choice={...selection,reason:selection.action==='archive'?$('reason').value:null};
  $('ticket-dialog').close();selection=null;$('reason').value='';
  doWork(async()=>{await api('ticket-action',choice);await load(true);notice(choice.action==='archive'?'Ticket archived; messages preserved.':'Ticket reopened.');});
});
$('pick-panel').addEventListener('change',()=>loadPanel($('pick-panel').value||'new-desk'));
$('settings').addEventListener('input',preview);
for(const id of ['search','status','priority-filter'])$(id).addEventListener('input',renderTickets);
for(const b of document.querySelectorAll('[data-view]'))b.addEventListener('click',()=>view(b.dataset.view));
$('refresh').addEventListener('click',()=>doWork(async()=>{await load(true);notice('Ticket activity refreshed.');}));
$('logout').addEventListener('click',()=>doWork(async()=>{await api('logout',{});reset();notice('Signed out.');}));
$('pair').addEventListener('click',()=>doWork(async()=>{
  const oneTime=code;code=null;$('pair').hidden=true;await api('pair',{code:oneTime});await load();notice('Pairing complete.');
}));
if(code&&/^[A-Za-z0-9_-]{43}$/.test(code))$('pair').hidden=false;
else load().catch(e=>{if(e.status!==401)notice(e.status?e.message:'Could not connect. Try again.');});
