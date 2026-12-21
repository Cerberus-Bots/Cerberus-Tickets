'use strict';
const {isIP}=require('node:net');

const FAQ_TOPICS=Object.freeze({
  'open-ticket':Object.freeze({label:'Open a Cerberus Tickets ticket',question:'How do I open a Cerberus Tickets ticket?'}),
  'ticket-privacy':Object.freeze({label:'Cerberus Tickets privacy',question:'Who can see a Cerberus Tickets ticket?'}),
  'no-api-key':Object.freeze({label:'Veyra without an API key',question:'Can I use Veyra AI without an API key?'}),
  'self-host':Object.freeze({label:'Self-host Veyra',question:'How do I self-host Veyra AI?'}),
  'veyra-echo':Object.freeze({label:'Veyra Echo',question:'What is Veyra Echo?'}),
  'bug-report':Object.freeze({label:'Report a Veyra bug',question:'Where do I report a bug in Veyra AI?'}),
});
const MAX_BODY=16_384;
const TIMEOUT_MS=3_000;
function faqOrigin(value) {
  if(value==null||!value.trim())return null;
  let parsed;
  try {parsed=new URL(value.trim());} catch {}
  const host=parsed?.hostname;
  if(!host||parsed.protocol!=='https:'||parsed.port||parsed.username||parsed.password||parsed.pathname!=='/'||
    parsed.search||parsed.hash||!host.includes('.')||host.endsWith('.')||isIP(host)||
    /\.(?:local|localhost|internal|test|invalid|onion|home\.arpa)$/i.test(host)) {
    throw new Error('VEYRA_SUPPORT_ORIGIN must be a public HTTPS origin with no path, query, credentials, or custom port.');
  }
  return parsed.origin;
}
function safeSource(value,origin) {
  if(typeof value!=='string'||value.length>400||/[\s<>]/u.test(value))return null;
  let url;
  try {url=new URL(value);} catch {return null;}
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.search)return null;
  const apiDocs=url.origin===origin&&!url.hash&&/^\/docs(?:\/[a-z0-9._~-]+)*\/?$/i.test(url.pathname);
  const githubDocs=url.origin==='https://github.com'&&(
    (/^\/lowtidecoder\/veyra-ai\/?$/i.test(url.pathname)&&['#choose-where-your-model-runs','#run-with-docker',''].includes(url.hash))||
    (/^\/lowtidecoder\/(?:veyra-ai\/issues|veyra-echo)\/?$/i.test(url.pathname)&&!url.hash)
  );
  const ticketDocs=url.origin==='https://cerberustickets.wispbyte.app'&&url.pathname==='/'&&['#commands','#privacy'].includes(url.hash);
  return apiDocs||githubDocs||ticketDocs?url.href:null;
}
function safeAnswer(value) {
  if(typeof value!=='string')return '';
  return value.normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu,' ')
    .replace(/\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>]+/giu,'[link omitted]')
    .replace(/[@<>`\[\]()*_~|#\\]/gu,' ')
    .replace(/\s+/gu,' ').trim().slice(0,1_100);
}
async function readBoundedJson(response) {
  const type=response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase();
  const size=response.headers.get('content-length');
  if(type!=='application/json'||(size!==null&&(!/^\d+$/.test(size)||Number(size)>MAX_BODY))||!response.body)throw new Error('Bad upstream format');
  const reader=response.body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let output='',total=0,done=false;
  try {
    while(true){
      const part=await reader.read();
      if(part.done){done=true;break;}
      total+=part.value.byteLength;
      if(total>MAX_BODY)throw new Error('Upstream response too large');
      output+=decoder.decode(part.value,{stream:true});
    }
    return JSON.parse(output+decoder.decode());
  } finally {
    if(!done)void reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
async function lookupFaq(topic,origin,{fetchFn=fetch,timeoutMs=TIMEOUT_MS}={}) {
  if(!origin||typeof topic!=='string'||!Object.hasOwn(FAQ_TOPICS,topic))return null;
  const endpoint=new URL('/v1/lookup',faqOrigin(origin));
  const controller=new AbortController();
  let timer;
  try {
    const deadline=new Promise((_,reject)=>{
      timer=setTimeout(()=>{
        controller.abort();
        reject(new Error('FAQ deadline'));
      },timeoutMs);
    });
    const request=(async()=>{
      const response=await fetchFn(endpoint,{method:'POST',redirect:'error',signal:controller.signal,
        credentials:'omit',headers:{Accept:'application/json','Content-Type':'application/json'},
        body:JSON.stringify({question:FAQ_TOPICS[topic].question})});
      if(!response.ok)throw new Error('FAQ unavailable');
      const result=await readBoundedJson(response);
      if(result?.version!=='1'||result.matched!==true||result.question!==FAQ_TOPICS[topic].question)return null;
      const answer=safeAnswer(result.answer);
      if(!answer)return null;
      const sources=Array.isArray(result.sources)?[...new Set(result.sources.slice(0,8)
        .map(s=>safeSource(typeof s==='string'?s:s?.url,origin)).filter(Boolean))].slice(0,3):[];
      return {answer,sources};
    })();
    return await Promise.race([request,deadline]);
  } catch {return null;}
  finally {clearTimeout(timer);controller.abort();}
}
module.exports={FAQ_TOPICS,faqOrigin,lookupFaq};
