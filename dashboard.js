'use strict';
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const {randomBytes,timingSafeEqual}=require('node:crypto');
const {snowflake}=require('./state');
const {validSlug}=require('./panels');
const {normalizePolicy}=require('./advanced');
const storeFile=n=>fs.readFileSync(path.join(__dirname,'dashboard',n));
const root='/dashboard';
const PUBLIC_FILES={
  [root]:['index.html','text/html; charset=utf-8'],
  [root+'/app.js']:['app.js','text/javascript; charset=utf-8'],
  [root+'/style.css']:['style.css','text/css; charset=utf-8'],
  [root+'/logo.png']:['../docs/cerberus-tickets-logo.png','image/png'],
};
const PAIR_TTL=3*60*1000, SESSION_TTL=20*60*1000;
const random=()=>randomBytes(32).toString('base64url');
const validID=id=>typeof id==='string'&&snowflake.test(id);
function config(env) {
  if (!env.DASHBOARD_ORIGIN) return null;
  const origin=new URL(env.DASHBOARD_ORIGIN);
  const dev=env.DASHBOARD_LOCAL_DEV==='true';
  if (origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash) throw Error('DASHBOARD_ORIGIN must be a bare origin.');
  if (dev ? (origin.protocol!=='http:'||origin.hostname!=='127.0.0.1') : origin.protocol!=='https:') throw Error('Dashboard requires HTTPS except explicit loopback-only development.');
  const key=env.DASHBOARD_TLS_KEY, cert=env.DASHBOARD_TLS_CERT;
  if (!!key!==!!cert || dev&&(key||cert)) throw Error('Use both TLS files together, or neither with a local reverse proxy.');
  const bind=env.DASHBOARD_BIND||'127.0.0.1';
  if (bind!=='127.0.0.1' && (dev||!key)) throw Error('Non-loopback dashboard bind requires native TLS files.');
  const port=Number(env.DASHBOARD_PORT||origin.port||'8080');
  if(!Number.isInteger(port)||port<1||port>65535) throw Error('DASHBOARD_PORT is invalid.');
  if(dev&&Number(origin.port||80)!==port) throw Error('Development origin port must match DASHBOARD_PORT.');
  return {origin:origin.origin,host:origin.host,dev,bind,port,tls:key?{key:fs.readFileSync(key),cert:fs.readFileSync(cert),minVersion:'TLSv1.2'}:null};
}
function fault(status,message){return Object.assign(Error(message),{status});}
function eq(a,b){
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length||a.length>128) return false;
  const x=Buffer.from(a), y=Buffer.from(b);
  return x.length===y.length&&timingSafeEqual(x,y);
}
function limit(map,key,n,window,now) {
  const a=map.get(key);
  if(!a||a.until<=now) {
    if(map.size>=4096) throw fault(429,'Too many requests. Wait and retry.');
    map.set(key,{count:1,until:now+window});
  }else if(++a.count>n) throw fault(429,'Too many requests. Wait and retry.');
}
function prune(map,now,key='expires') {
  for(const [id,e] of map) if(e[key]<=now)map.delete(id);
}
function cookieValue(req,name){
  const entries=(req.headers.cookie||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='));
  return entries.length===1?entries[0].slice(name.length+1):null;
}
async function readJSON(req) {
  if(req.headers['content-type']!=='application/json') throw fault(415,'Use application/json.');
  const chunks=[];let length=0;
  for await(const chunk of req){
    length+=chunk.length;
    if(length>4096){
      req.resume();
      throw fault(413,'Request too large.');
    }
    chunks.push(chunk);
  }
  try{
    const parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!parsed||Array.isArray(parsed)||typeof parsed!=='object') throw Error();
    return parsed;
  }catch{throw fault(400,'Invalid JSON.');}
}
function createDashboard(settings,adapter,clock=Date.now) {
  const pairs=new Map(), sessions=new Map(), hits=new Map();
  const cookieName=settings.dev?'ct_dev':'__Host-ct_session';
  const cookies=(value,max)=>cookieName+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+max+(settings.dev?'':'; Secure');
  const pages=new Map(Object.entries(PUBLIC_FILES).map(([url,[file,mime]])=>[url,{mime,body:storeFile(file)}]));
  function pair({guildId,userId}) {
    if(!validID(guildId)||!validID(userId)) throw fault(400,'Invalid Discord IDs.');
    const now=clock();
    prune(pairs,now);
    const identity=guildId+':'+userId;
    prune(hits,now,'until');
    limit(hits,'issue:'+identity,4,3*60*1000,now);
    if(pairs.size>=500) throw fault(429,'Dashboard is busy.');
    for(const [code,row] of pairs)if(row.identity===identity)pairs.delete(code);
    const code=random();
    pairs.set(code,{identity,guildId,userId,expires:now+PAIR_TTL});
    return settings.origin+root+'#pair='+code;
  }
  async function live(binding) {
    const guild=await adapter.authorize(binding.guildId,binding.userId);
    if(!guild)throw fault(403,'Administrator access on this Discord server is required.');
    return guild;
  }
  async function handle(req,res) {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    if(!settings.dev)res.setHeader('Strict-Transport-Security','max-age=31536000');
    const json=(code,data)=>{
      res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(data));
    };
    try{
      const now=clock();
      prune(pairs,now);prune(sessions,now);prune(hits,now,'until');
      if(req.headers.host!==settings.host)throw fault(421,'Incorrect dashboard host.');
      const route=req.url;
      const method=req.method;
      const site=req.headers['sec-fetch-site'];
      if(pages.has(route)&&method==='GET'){
        const {mime,body}=pages.get(route);
        res.writeHead(200,{'Content-Type':mime});res.end(body);return;
      }
      if(!route?.startsWith(root+'/api/'))throw fault(404,'Page not found.');
      if(site&&site!=='same-origin')throw fault(403,'Dashboard requests must be same-origin.');
      if(method==='POST'&&req.headers.origin!==settings.origin)throw fault(403,'Dashboard origin did not match.');
      if(req.headers.origin&&req.headers.origin!==settings.origin)throw fault(403,'Dashboard origin did not match.');
      // Do not trust forwarding headers for identity/rate limits.
      limit(hits,'ip:'+req.socket.remoteAddress,180,60*1000,now);
      if(route===root+'/api/pair'&&method==='POST'){
        limit(hits,'pair:'+req.socket.remoteAddress,30,60*1000,now);
        const {code}=await readJSON(req);
        const binding=typeof code==='string'&&/^[A-Za-z0-9_-]{43}$/.test(code)?pairs.get(code):null;
        if(!binding||binding.expires<=clock())throw fault(401,'Pairing expired or was already used. Run /ticket dashboard again.');
        pairs.delete(code);  // Mark consumed before an async Discord lookup.
        await live(binding);
        if(sessions.size>=500)throw fault(429,'Dashboard is busy.');
        const previous=cookieValue(req,cookieName);
        if(previous)sessions.delete(previous);
        const sid=random();
        sessions.set(sid,{guildId:binding.guildId,userId:binding.userId,csrf:random(),expires:clock()+SESSION_TTL});
        res.setHeader('Set-Cookie',cookies(sid,SESSION_TTL/1000));
        return json(200,{ok:true});
      }
      const sid=cookieValue(req,cookieName), binding=sid&&sessions.get(sid);
      const assertSession=()=>{
        if(!binding||sessions.get(sid)!==binding||binding.expires<=clock())throw fault(401,'Pair with /ticket dashboard.');
      };
      assertSession();
      if(method==='POST'&&!eq(binding.csrf,req.headers['x-ct-csrf']))throw fault(403,'Invalid dashboard request token.');
      if(route===root+'/api/logout'&&method==='POST'){
        sessions.delete(sid);
        res.setHeader('Set-Cookie',cookies('',0));
        return json(200,{ok:true});
      }
      if(!(route===root+'/api/state'&&method==='GET')&&!(route===root+'/api/publish'&&method==='POST')&&!(route===root+'/api/ticket-action'&&method==='POST'))throw fault(404,'Page not found.');
      limit(hits,'session:'+sid,40,60*1000,now);
      const guild=await live(binding);
      if(route.endsWith('/state')) {
        // Authorization and metadata retrieval can outlive logout, expiry or
        // session replacement. Do not return staff data for a revoked session.
        assertSession();
        const metadata=await adapter.read(guild,binding);
        assertSession();
        return json(200,{...metadata,csrf:binding.csrf});
      }
      if(route===root+'/api/ticket-action'){
        limit(hits,'ticket-action:'+binding.guildId+':'+binding.userId,10,60*1000,now);
        const body=await readJSON(req);assertSession();
        if(!validID(body.channel)||!['archive','reopen'].includes(body.action)||Object.keys(body).some(k=>!['channel','action','reason'].includes(k))||
          (body.action==='archive'&&(typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>400))||
          (body.action==='reopen'&&body.reason!=null))throw fault(400,'Invalid ticket action.');
        if(typeof adapter.ticketAction!=='function')throw fault(404,'Ticket actions are not enabled.');
        const result=await adapter.ticketAction(guild,binding,{channel:body.channel,action:body.action,reason:body.reason?.trim()||null},assertSession);
        return json(200,result);
      }
      limit(hits,'publish:'+binding.guildId+':'+binding.userId,5,60*1000,now);
      const body=await readJSON(req);
      // Reading a request body and waiting in the Discord queue can outlive
      // a session. Pass a guard to the adapter for the final mutation boundary.
      assertSession();
      if(!validID(body.staff)||!validID(body.channel)||!(body.category==null||validID(body.category))||!(body.log==null||validID(body.log))||Object.keys(body).some(k=>!['staff','channel','category','log','slug','policy'].includes(k)))throw fault(400,'Choose valid roles and channels from the current server.');
      if(body.slug!==undefined&&!validSlug(body.slug))throw fault(400,'Invalid panel slug.');
      const policy=body.policy===undefined?undefined:normalizePolicy(body.policy);
      const result=await adapter.publish(guild,binding,{staff:body.staff,channel:body.channel,category:body.category||null,log:body.log||null,...(body.slug===undefined?{}:{slug:body.slug}),...(policy===undefined?{}:{policy})},assertSession);
      return json(200,result);
    }catch(err){
      if(res.headersSent){res.end();return;}
      const status=err.status&&[400,401,403,404,413,415,421,429].includes(err.status)?err.status:err.userFacing?400:503;
      json(status,{error:status===503?'Discord or the dashboard is temporarily unavailable. Try again later.':err.message});
    }
  }
  const server=settings.tls?https.createServer(settings.tls,handle):http.createServer(handle);
  server.requestTimeout=12000;server.headersTimeout=8000;server.keepAliveTimeout=3000;
  return {server,pair,start:()=>server.listen(settings.port,settings.bind),stop:()=>{pairs.clear();sessions.clear();hits.clear();if(server.listening)server.close();}};
}
module.exports={config,createDashboard};
