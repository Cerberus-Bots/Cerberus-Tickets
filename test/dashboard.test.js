'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const http=require('node:http');
const {once}=require('node:events');
const {createDashboard,config}=require('../dashboard');
const {discordDashboardAdapter,publishPanel}=require('../index');
const {ChannelType,Collection,PermissionsBitField}=require('discord.js');
const id=(n)=>String(n).repeat(18);
const A=id(1),B=id(2),U=id(3),STAFF=id(4),CHANNEL=id(5),OTHER=id(6),BOT=id(7);
const ORIGIN='https://tickets.example.test', HOST='tickets.example.test';

async function fixture(t){
  let allowed=true, now=Date.now();
  const seen=[], commits=[];
  let authorized, waitingPublish, waitingRead;
  const nextAuthorization=()=>new Promise(resolve=>{authorized=resolve;});
  const pauseRead=()=>{
    let entered, finish;
    const started=new Promise(resolve=>{entered=resolve;});
    const wait=new Promise(resolve=>{finish=resolve;});
    waitingRead={entered,wait};
    return {started,finish};
  };
  const pausePublish=()=>{
    let entered, finish;
    const started=new Promise(resolve=>{entered=resolve;});
    const wait=new Promise(resolve=>{finish=resolve;});
    waitingPublish={entered,wait};
    return {started,finish};
  };
  const dash=createDashboard({origin:ORIGIN,host:HOST,dev:false},{
    authorize:async(guildId,userId)=>{
      seen.push([guildId,userId]);
      if(authorized){authorized();authorized=null;}
      return allowed?{id:guildId}:null;
    },
    read:async(guild)=>{
      if(waitingRead){
        const gate=waitingRead;
        waitingRead=null;
        gate.entered();
        await gate.wait;
      }
      return {guild:{name:guild.id},tickets:[{number:1,topic:'Appeal',claimed:false,openedAt:now}]};
    },
    ticketAction:async(guild,binding,values,assertSession)=>{assertSession();commits.push({guild,binding,values});return {ok:true};},
    publish:async(guild,binding,values,assertSession)=>{
      if(waitingPublish){
        const gate=waitingPublish;
        waitingPublish=null;
        gate.entered();
        await gate.wait;
      }
      assertSession?.();
      commits.push({guild,binding,values});
      return {ok:true,url:'https://discord.com/channels/'+guild.id+'/'+values.channel+'/message'};
    },
  },()=>now);
  dash.server.listen(0,'127.0.0.1');await once(dash.server,'listening');
  t.after(()=>dash.stop());
  const beginRequest=(route,{method='GET',body,cookie,origin=ORIGIN,csrf,site='same-origin',host=HOST}={})=>{
    let req;
    const response=new Promise((resolve,reject)=>{
      const headers={Host:host,Origin:origin,'Sec-Fetch-Site':site};
      if(body!==undefined) headers['Content-Type']='application/json';
      if(cookie)headers.Cookie=cookie;
      if(csrf)headers['X-CT-CSRF']=csrf;
      req=http.request({host:'127.0.0.1',port:dash.server.address().port,path:'/dashboard'+route,method,headers},res=>{
        let chunks='';
        res.setEncoding('utf8');
        res.on('data',c=>{chunks+=c;});
        res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:chunks,body:res.headers['content-type']?.includes('application/json')?JSON.parse(chunks):undefined}));
      });
      req.on('error',reject);
    });
    return {req,response};
  };
  const request=(route,opts={})=>{
    const {req,response}=beginRequest(route,opts);
    req.end(opts.body!==undefined?JSON.stringify(opts.body):undefined);
    return response;
  };
  const partialPublish=({cookie,csrf},body)=>{
    const authorized=nextAuthorization();
    const {req,response}=beginRequest('/api/publish',{method:'POST',body,cookie,csrf});
    const json=JSON.stringify(body);
    req.write(json.slice(0,1));
    return {authorized,finish:()=>req.end(json.slice(1)),response};
  };
  const pair=()=>new URLSearchParams(new URL(dash.pair({guildId:A,userId:U})).hash.slice(1)).get('pair');
  return {pair,request,partialPublish,pausePublish,pauseRead,seen,commits,revoke:()=>{allowed=false;},advance:ms=>{now+=ms;}};
}
test('production HTTPS is mandatory and a public bind requires native TLS',()=>{
  assert.equal(config({}),null);
  assert.throws(()=>config({DASHBOARD_ORIGIN:'http://example.com'}),/requires HTTPS/);
  assert.throws(()=>config({DASHBOARD_ORIGIN:ORIGIN,DASHBOARD_BIND:'0.0.0.0'}),/requires native TLS/);
  assert.throws(()=>config({DASHBOARD_ORIGIN:'http://127.0.0.1:8081',DASHBOARD_LOCAL_DEV:'true',DASHBOARD_PORT:'8080'}),/port must match/);
  assert.equal(config({DASHBOARD_ORIGIN:'http://127.0.0.1:8080',DASHBOARD_LOCAL_DEV:'true'}).bind,'127.0.0.1');
});
test('valid one-time pairing, cookie flags, metadata-only data and scoped publish',async t=>{
  const x=await fixture(t), code=x.pair();
  assert.equal((await x.request('/api/state')).status,401);
  const denied=await x.request('/api/pair',{method:'POST',body:{code},origin:'https://untrusted.example'});
  assert.equal(denied.status,403);
  const p=await x.request('/api/pair',{method:'POST',body:{code}});
  assert.equal(p.status,200);
  const cookieHeader=p.headers['set-cookie'][0];
  assert.match(cookieHeader,/^__Host-ct_session=/);
  for(const flag of ['HttpOnly','SameSite=Strict','Secure','Path=/'])assert.ok(cookieHeader.includes(flag));
  const cookie=cookieHeader.split(';')[0];
  assert.equal((await x.request('/api/pair',{method:'POST',body:{code}})).status,401);
  const data=await x.request('/api/state',{cookie});
  assert.equal(data.status,200);assert.equal(data.body.guild.name,A);
  assert.equal(data.headers['cache-control'],'no-store');assert.equal(data.headers['referrer-policy'],'no-referrer');
  const legit={staff:STAFF,channel:CHANNEL,category:null,log:null};
  assert.equal((await x.request('/api/publish',{method:'POST',body:legit,cookie})).status,403);
  assert.equal((await x.request('/api/publish',{method:'POST',body:{...legit,guildId:B},cookie,csrf:data.body.csrf})).status,400);
  const command=await x.request('/api/publish',{method:'POST',body:legit,cookie,csrf:data.body.csrf});
  assert.equal(command.status,200);
  assert.equal(x.commits.length,1);
  assert.equal(x.commits[0].guild.id,A);assert.equal(x.commits[0].binding.userId,U);
  assert.ok(x.seen.every(([g,u])=>g===A&&u===U));
  x.revoke();
  assert.equal((await x.request('/api/state',{cookie})).status,403);
  assert.equal((await x.request('/api/publish',{method:'POST',body:legit,cookie,csrf:data.body.csrf})).status,403);
  assert.equal(x.commits.length,1);
});
test('expiry, logout, host checks and pairing revocation',async t=>{
  const x=await fixture(t);
  assert.equal((await x.request('',{host:'imposter.test'})).status,421);
  const page=await x.request('');
  assert.equal(page.status,200);
  assert.match(page.headers['content-security-policy'],/frame-ancestors 'none'/);
  assert.match(page.text,/Pair from Discord/);
  const expired=x.pair();x.advance(181000);
  assert.equal((await x.request('/api/pair',{method:'POST',body:{code:expired}})).status,401);
  const replaced=x.pair(), code=x.pair();
  assert.equal((await x.request('/api/pair',{method:'POST',body:{code:replaced}})).status,401);
  const p=await x.request('/api/pair',{method:'POST',body:{code}});
  const cookie=p.headers['set-cookie'][0].split(';')[0];
  const d=await x.request('/api/state',{cookie});
  assert.equal((await x.request('/api/state',{cookie,site:'cross-site'})).status,403);
  const logged=await x.request('/api/logout',{method:'POST',body:{},cookie,csrf:d.body.csrf});
  assert.equal(logged.status,200);assert.match(logged.headers['set-cookie'][0],/Max-Age=0/);
  assert.equal((await x.request('/api/state',{cookie})).status,401);
  const p2=await x.request('/api/pair',{method:'POST',body:{code:x.pair()}});
  const cookie2=p2.headers['set-cookie'][0].split(';')[0];
  x.advance(1201000);
  assert.equal((await x.request('/api/state',{cookie:cookie2})).status,401);
});
test('a delayed publish cannot use a logged-out or expired session',async t=>{
  for(const invalidate of ['logout','expiry']){
    await t.test(invalidate,{timeout:3000},async t=>{
      const x=await fixture(t);
      const paired=await x.request('/api/pair',{method:'POST',body:{code:x.pair()}});
      const cookie=paired.headers['set-cookie'][0].split(';')[0];
      const {body:{csrf}}=await x.request('/api/state',{cookie});
      const publish=x.partialPublish({cookie,csrf},{staff:STAFF,channel:CHANNEL});
      await publish.authorized;
      try{
        if(invalidate==='logout')assert.equal((await x.request('/api/logout',{method:'POST',body:{},cookie,csrf})).status,200);
        else x.advance(20*60*1000+1);
      }finally{publish.finish();}
      const result=await publish.response;
      assert.equal(result.status,401);
      assert.equal(x.commits.length,0);
    });
  }
});
test('logout cancels a publish waiting on the adapter before mutation',{timeout:3000},async t=>{
  const x=await fixture(t);
  const paired=await x.request('/api/pair',{method:'POST',body:{code:x.pair()}});
  const cookie=paired.headers['set-cookie'][0].split(';')[0];
  const {body:{csrf}}=await x.request('/api/state',{cookie});
  const gate=x.pausePublish();
  const response=x.request('/api/publish',{method:'POST',body:{staff:STAFF,channel:CHANNEL},cookie,csrf});
  await gate.started;
  try{
    assert.equal((await x.request('/api/logout',{method:'POST',body:{},cookie,csrf})).status,200);
  }finally{gate.finish();}
  assert.equal((await response).status,401);
  assert.equal(x.commits.length,0);
});
test('state response does not disclose metadata after session invalidation during a read',async t=>{
  for(const invalidate of ['logout','expiry','replacement']){
    await t.test(invalidate,{timeout:3000},async t=>{
      const x=await fixture(t);
      const paired=await x.request('/api/pair',{method:'POST',body:{code:x.pair()}});
      const cookie=paired.headers['set-cookie'][0].split(';')[0];
      const {body:{csrf}}=await x.request('/api/state',{cookie});
      const gate=x.pauseRead();
      const pending=x.request('/api/state',{cookie});
      await gate.started;
      try{
        if(invalidate==='logout')assert.equal((await x.request('/api/logout',{method:'POST',body:{},cookie,csrf})).status,200);
        else if(invalidate==='replacement')assert.equal((await x.request('/api/pair',{method:'POST',body:{code:x.pair()},cookie})).status,200);
        else x.advance(20*60*1000+1);
      }finally{gate.finish();}
      const response=await pending;
      assert.equal(response.status,401);
      assert.equal(response.body.tickets,undefined);
      assert.equal(response.body.guild,undefined);
      assert.equal(response.body.csrf,undefined);
    });
  }
});
test('Discord adapter reads only bound metadata and publishes using the existing panel writer',async()=>{
  const perms=new PermissionsBitField(PermissionsBitField.Flags.Administrator);
  const bot={id:BOT,permissions:perms};
  const staff={id:STAFF,name:'Support',managed:false};
  let posted=0;
  const ch={id:CHANNEL,name:'support',type:ChannelType.GuildText,permissionsFor:()=>perms,
    send:async payload=>{posted++;assert.equal(payload.components[0].toJSON().components[0].custom_id,'ct:open');return {id:'panel-new',url:'https://discord.com/channels/'+A+'/'+CHANNEL+'/panel-new'};}};
  const ticketChannel={id:OTHER,name:'private test ticket',type:ChannelType.GuildText,permissionsFor:()=>perms,permissionOverwrites:{cache:new Collection()}};
  const allChannels=new Collection([[CHANNEL,ch],[OTHER,ticketChannel]]);
  const allRoles=new Collection([[STAFF,staff]]);
  const guild={id:A,name:'Test Guild',members:{me:bot,fetch:async opts=>{assert.equal(opts.force,true);return {permissions:perms};}},
    channels:{fetch:async v=>v?allChannels.get(v):allChannels},roles:{fetch:async v=>v?allRoles.get(v):allRoles}};
  const store={data:{guilds:{[A]:{next:10}},tickets:{
    [OTHER]:{guild:A,channel:OTHER,number:9,kind:'report',owner:'never show owner',createdAt:1,claim:'never show claimant',guests:['never show guest']},
    fake:{guild:B,channel:'fake',number:12,kind:'report',owner:'other guild',createdAt:2},
  }},change(edit){edit(this.data);}};
  const client={isReady:()=>true,guilds:{fetch:async v=>{assert.equal(v,A);return guild;}}};
  const adapter=discordDashboardAdapter(client,store,(_id,job)=>job(),A);
  assert.equal(await adapter.authorize(B,U),null);
  const scope=await adapter.authorize(A,U);
  const info=await adapter.read(scope);
  assert.equal(info.counts.open,1); assert.equal(info.tickets[0].number,9);
  assert.ok(!JSON.stringify(info).includes('never show'));
  assert.ok(!JSON.stringify(info).includes('private test ticket'));
  await assert.rejects(adapter.publish(scope,{guildId:A,userId:U},{staff:STAFF,channel:OTHER,category:null,log:null},()=>{}),/not active ticket channels/);
  await assert.rejects(publishPanel(guild,store,{staff,channel:ch,category:null,log:ticketChannel}),/staff-only/);
  let guardChecks=0;
  await assert.rejects(adapter.publish(scope,{guildId:A,userId:U},{staff:STAFF,channel:CHANNEL,category:null,log:null},()=>{
    if(++guardChecks===2)throw Object.assign(Error('Session expired'),{status:401});
  }),/Session expired/);
  assert.equal(posted,0);
  assert.equal(store.data.guilds[A].panel,undefined);
  const result=await adapter.publish(scope,{guildId:A,userId:U},{staff:STAFF,channel:CHANNEL,category:null,log:null},()=>{});
  assert.equal(result.ok,true);assert.equal(posted,1);
  assert.equal(store.data.guilds[A].next,10);
  assert.equal(store.data.guilds[A].panel,'panel-new');
  assert.equal(store.data.guilds[A].channel,CHANNEL);
  assert.equal(store.data.tickets[OTHER].owner,'never show owner');
});

test('advanced publish validates named panel and settings, without accepting a foreign guild or unsafe values',async t=>{
  const x=await fixture(t);
  const p=await x.request('/api/pair',{method:'POST',body:{code:x.pair()}});
  const cookie=p.headers['set-cookie'][0].split(';')[0],data=await x.request('/api/state',{cookie});
  const csrf=data.body.csrf;
  const body={staff:STAFF,channel:CHANNEL,slug:'billing',policy:{title:'Billing desk',topics:['Invoice support'],questions:['Order reference'],mode:'buttons',limit:2}};
  const published=await x.request('/api/publish',{method:'POST',body,cookie,csrf});
  assert.equal(published.status,200);assert.equal(x.commits[0].values.slug,'billing');
  assert.equal(x.commits[0].values.policy.topics[0],'Invoice support');
  for(const bad of [{...body,slug:'../private'},{...body,guildId:B},{...body,policy:{...body.policy,limit:999}},{...body,policy:{...body.policy,token:'not allowed'}}]){
    assert.equal((await x.request('/api/publish',{method:'POST',body:bad,cookie,csrf})).status,400);
  }
  assert.equal(x.commits.length,1);
});

test('dashboard archive/reopen requests require same-origin CSRF, valid actions and the paired guild',async t=>{
  const x=await fixture(t);
  const p=await x.request('/api/pair',{method:'POST',body:{code:x.pair()}}),cookie=p.headers['set-cookie'][0].split(';')[0];
  const state=await x.request('/api/state',{cookie}),csrf=state.body.csrf;
  const body={channel:CHANNEL,action:'archive',reason:'Resolved'};
  assert.equal((await x.request('/api/ticket-action',{method:'POST',body,cookie})).status,403);
  for(const bad of [{...body,action:'delete'},{...body,guildId:B},{...body,reason:' '}]){
    assert.equal((await x.request('/api/ticket-action',{method:'POST',body:bad,cookie,csrf})).status,400);
  }
  assert.equal((await x.request('/api/ticket-action',{method:'POST',body,cookie,csrf})).status,200);
  assert.equal(x.commits.length,1);assert.equal(x.commits[0].binding.guildId,A);
  x.revoke();
  assert.equal((await x.request('/api/ticket-action',{method:'POST',body:{channel:CHANNEL,action:'reopen'},cookie,csrf})).status,403);
});
