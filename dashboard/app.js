'use strict';
const $=id=>document.getElementById(id);
let code=new URLSearchParams(location.hash.slice(1)).get('pair');
if(location.hash) history.replaceState(null,'',location.pathname);
let csrf=null, busy=false;
const date=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
function notice(text){$('notice').textContent=text;}
async function api(path,body) {
  const opts={credentials:'same-origin',cache:'no-store'};
  if(body!==undefined)Object.assign(opts,{method:'POST',headers:{'Content-Type':'application/json',...(csrf?{'X-CT-CSRF':csrf}:{})},body:JSON.stringify(body)});
  const r=await fetch('/dashboard/api/'+path,opts);
  const result=await r.json();
  if(!r.ok)throw Object.assign(Error(result.error||'Request failed.'),{status:r.status});
  return result;
}
function reset(){
  csrf=null;
  $('workspace').hidden=true;$('logout').hidden=true;$('signin').hidden=false;
  $('title').textContent='Staff dashboard';
  $('tickets').replaceChildren();$('panel-link').hidden=true;$('panel-link').removeAttribute('href');
  for(const id of ['staff','channel','category','log'])$(id).replaceChildren();
}
function choices(id,items,current,empty,prefix='') {
  const options=items.map(item=>new Option(prefix+item.name,item.id));
  $(id).replaceChildren(new Option(empty,''),...options);
  $(id).value=items.some(i=>i.id===current)?current:'';
}
async function load(preserve=false) {
  const state=await api('state');
  csrf=state.csrf;
  $('title').textContent=state.guild.name;
  $('open-count').textContent=state.counts.open;
  $('claimed-count').textContent=state.counts.claimed;
  const s=state.settings||{};
  const selected=id=>preserve?$(id).value:s[id];
  choices('staff',state.roles,selected('staff'),'Choose a role','@');
  choices('channel',state.textChannels,selected('channel'),'Choose a channel','#');
  choices('category',state.categories,selected('category'),'No category');
  choices('log',state.textChannels,selected('log'),'Do not store transcripts','#');
  $('list-caption').textContent=state.counts.open===0?'No open tickets.':state.counts.open>100?'Showing the latest 100 open tickets.':'Ticket metadata only. No message contents.';
  $('tickets').replaceChildren(...state.tickets.map(t=>{
    const row=document.createElement('tr');
    for(const text of ['#'+t.number,t.topic,t.claimed?'Claimed':'Unclaimed',date.format(t.openedAt)]) {
      const td=document.createElement('td');td.textContent=text;row.append(td);
    }
    return row;
  }));
  $('workspace').hidden=false;$('logout').hidden=false;$('signin').hidden=true;
}
async function doWork(fn){
  if(busy)return;
  busy=true;
  for(const id of ['publish','pair','refresh','logout'])$(id).disabled=true;
  try{await fn();}
  catch(e){
    if(e.status===401||e.status===403)reset();
    notice(e.status?e.message:'Could not connect. Try again.');
  }finally{
    busy=false;for(const id of ['publish','pair','refresh','logout'])$(id).disabled=false;
  }
}
$('settings').addEventListener('submit',e=>{
  e.preventDefault();
  doWork(async()=>{
    notice('Publishing your panel…');
    const values=new FormData(e.currentTarget||$('settings'));
    const result=await api('publish',{
      staff:values.get('staff'),channel:values.get('channel'),
      category:values.get('category')||null,log:values.get('log')||null,
    });
    const link=new URL(result.url);
    if(link.origin==='https://discord.com'&&link.pathname.startsWith('/channels/')){
      $('panel-link').href=link.href;$('panel-link').hidden=false;
    }
    notice('Default panel published. Only its previous message has been replaced.');
  });
});
$('refresh').addEventListener('click',()=>doWork(async()=>{await load(true);notice('Ticket activity refreshed.');}));
$('logout').addEventListener('click',()=>doWork(async()=>{await api('logout',{});reset();notice('Signed out.');}));
$('pair').addEventListener('click',()=>doWork(async()=>{
  const oneTime=code;code=null;$('pair').hidden=true;
  await api('pair',{code:oneTime});await load();notice('Pairing complete.');
}));
if(code&&/^[A-Za-z0-9_-]{43}$/.test(code))$('pair').hidden=false;
else load().catch(e=>{if(e.status!==401)notice(e.status?e.message:'Could not connect. Try again.');});
