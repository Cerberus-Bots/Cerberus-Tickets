'use strict';
// Version 2 policy is optional. The v1 state is still readable and no data
// migration or reset is required. Never store intake answers in dashboard data.
const {snowflake}=require('./state');
const DEFAULT_TOPICS=Object.freeze({support:'General support',report:'Report an issue',appeal:'Moderation appeal',billing:'Billing or account support'});
const emptyPolicy=()=>({title:'Cerberus Tickets',intro:'',topics:Object.values(DEFAULT_TOPICS),questions:[],limit:1,cooldown:30,priority:'normal',requiredRole:null,mode:'menu',claimLimit:0,opens:0,closes:0,snippets:[]});
function normalizePolicy(input) {
  const fail=()=>{throw Object.assign(Error('Invalid panel settings. Check the field lengths, limits and required role.'),{userFacing:true,status:400});};
  if(!input||typeof input!=='object'||Array.isArray(input))return fail();
  const defaults=emptyPolicy();
  if(Object.keys(input).some(k=>!Object.hasOwn(defaults,k)))return fail();
  const p={...defaults,...input};
  const line=(v,max,min=1)=>typeof v==='string'&&v.trim().length>=min&&v.trim().length<=max&&!/[\r\n\u0000-\u001f]/.test(v);
  if(!line(p.title,100)||typeof p.intro!=='string'||p.intro.length>500||
     !Array.isArray(p.topics)||p.topics.length<1||p.topics.length>10||
     !p.topics.every(v=>line(v,45))||new Set(p.topics.map(v=>v.trim().toLowerCase())).size!==p.topics.length||
     !Array.isArray(p.questions)||p.questions.length>4||!p.questions.every(v=>line(v,45))||
     !Number.isInteger(p.limit)||p.limit<1||p.limit>5||
     !Number.isInteger(p.cooldown)||p.cooldown<10||p.cooldown>600||
     !['low','normal','high','urgent'].includes(p.priority)||
     !(p.requiredRole===null||typeof p.requiredRole==='string'&&snowflake.test(p.requiredRole))||
     !Number.isInteger(p.claimLimit)||p.claimLimit<0||p.claimLimit>50||
     !Number.isInteger(p.opens)||p.opens<0||p.opens>23||!Number.isInteger(p.closes)||p.closes<0||p.closes>23||
     !Array.isArray(p.snippets)||p.snippets.length>5||!p.snippets.every(x=>typeof x==='string'&&x.trim().length>0&&x.length<=250)||
     !['menu','buttons'].includes(p.mode)||(p.mode==='buttons'&&p.topics.length>5))return fail();
  return {...p,title:p.title.trim(),intro:p.intro.trim(),topics:p.topics.map(v=>v.trim()),questions:p.questions.map(v=>v.trim()),snippets:p.snippets.map(v=>v.trim())};
}
function deskOpen(policy,now=Date.now()){
  if(!policy||policy.opens===policy.closes||policy.opens==null||policy.closes==null)return true;
  const hour=new Date(now).getUTCHours();
  return policy.opens<policy.closes?hour>=policy.opens&&hour<policy.closes:hour>=policy.opens||hour<policy.closes;
}
const topicMap=conf=>conf?.policy?Object.fromEntries(conf.policy.topics.map((label,i)=>['topic'+(i+1),label])):DEFAULT_TOPICS;
const topicLabel=t=>t.topicLabel||DEFAULT_TOPICS[t.kind]||'Support';
const archived=t=>Number.isFinite(t.archivedAt);
const guildHistory=(data,guild)=>Object.values(data.closedTickets?.[guild]||{});
const HISTORY_LIMIT=1000, RATING_WINDOW=7*86400000;
function recordClose(d,t,actor,now=Date.now(),kind='closed') {
  const records=(d.closedTickets??={})[t.guild]??={};
  const previous=records[t.number];
  if(previous&&previous.kind==='archived'&&kind==='closed'){previous.kind='closed';return;}
  records[t.number]={number:t.number,owner:t.owner,staff:snowflake.test(t.claim||'')?t.claim:(snowflake.test(actor||'')?actor:null),topic:topicLabel(t),openedAt:t.createdAt,closedAt:now,kind,...(previous?.rating?{rating:previous.rating}:{}),...(Number.isFinite(t.firstClaimAt)?{firstClaimAt:t.firstClaimAt}:{})};
  const keys=Object.keys(records).sort((a,b)=>records[b].closedAt-records[a].closedAt||Number(b)-Number(a));
  for(const k of keys.slice(HISTORY_LIMIT))delete records[k];
}
function rate(d,guild,user,number,rating,now=Date.now()) {
  const t=d.closedTickets?.[guild]?.[number];
  if(!t||t.owner!==user||now-t.closedAt>RATING_WINDOW||t.rating||!Number.isInteger(rating)||rating<1||rating>5)return false;
  t.rating=rating;
  return true;
}
function metrics(data,guild,now=Date.now()) {
  const closed=guildHistory(data,guild);
  const staff=new Map();
  const row=id=>{if(!staff.has(id))staff.set(id,{id,assigned:0,resolved:0,rated:0,totalRating:0,claimCount:0,totalClaimMs:0});return staff.get(id);};
  for(const t of Object.values(data.tickets))if(t.guild===guild&&!archived(t)&&snowflake.test(t.claim||''))row(t.claim).assigned++;
  for(const t of closed) {
    if(!snowflake.test(t.staff||''))continue;
    const r=row(t.staff);r.resolved++;
    if(t.rating){r.rated++;r.totalRating+=t.rating;}
    if(Number.isFinite(t.firstClaimAt)&&t.firstClaimAt>=t.openedAt){r.claimCount++;r.totalClaimMs+=t.firstClaimAt-t.openedAt;}
  }
  const rated=closed.filter(t=>Number.isInteger(t.rating)&&t.rating>=1&&t.rating<=5);
  return {resolved:closed.length,week:closed.filter(t=>t.closedAt>=now-7*86400000).length,month:closed.filter(t=>t.closedAt>=now-30*86400000).length,
    rated:rated.length,averageRating:rated.length?Math.round(rated.reduce((s,t)=>s+t.rating,0)/rated.length*10)/10:null,
    staff:[...staff.values()].map(({totalRating,totalClaimMs,claimCount,...r})=>({...r,averageRating:r.rated?Math.round(totalRating/r.rated*10)/10:null,averageClaimMinutes:claimCount?Math.round(totalClaimMs/claimCount/60000):null})).sort((a,b)=>b.resolved-a.resolved||b.assigned-a.assigned).slice(0,100)};
}
const escapeHTML=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function htmlTranscript(text) {
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>Cerberus Tickets transcript</title><style>body{background:#101d19;color:#eefcf3;font:16px/1.6 system-ui;max-width:900px;margin:40px auto;padding:16px}h1{color:#9af5d7}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#192c24;padding:24px;border-radius:12px}</style><h1>Private support transcript</h1><p>Participant content is untrusted. No remote resources or active links are loaded.</p><pre>'+escapeHTML(text)+'</pre></html>';
}
module.exports={deskOpen,DEFAULT_TOPICS,emptyPolicy,normalizePolicy,topicMap,topicLabel,archived,recordClose,rate,metrics,htmlTranscript,HISTORY_LIMIT,RATING_WINDOW};
