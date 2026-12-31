'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Store}=require('../state');
const {normalizePolicy,emptyPolicy,deskOpen,recordClose,rate,metrics,htmlTranscript,HISTORY_LIMIT}=require('../advanced');
const {showOpen,open,publishPanel,action,discordDashboardAdapter,panel}=require('../index');
const {summarize}=require('../ticket-queue');
const {ChannelType,PermissionsBitField,OverwriteType,Collection}=require('discord.js');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const id=n=>String(100000000000000000n+BigInt(n));
const G=id(1),G2=id(2),OWNER=id(3),STAFF=id(4),ACTOR=id(5),GUEST=id(6),BOT=id(7),CH=id(8),PANEL=id(9),ROLE=id(10),OTHER=id(11),LOG=id(12);
const P=PermissionsBitField.Flags;
const bits=v=>new PermissionsBitField(v||0n);
const base={number:7,guild:G,owner:OWNER,staff:STAFF,channel:CH,kind:'support',panel:'default',createdAt:100,guests:[GUEST],claim:ACTOR};
const policy=normalizePolicy({...emptyPolicy(),title:'Player support',topics:['Access issues','Appeals'],questions:['What happened?','What did you try?'],priority:'high',mode:'buttons',limit:2,cooldown:60,requiredRole:ROLE,claimLimit:1,snippets:['Please share an error message.']});
function storeFixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ct-v2-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const filename=path.join(dir,'tickets.json'),store=new Store(filename);
  return {store,filename};
}
test('advanced panels are bounded, validate all types, and support UTC overnight hours',()=>{
  for(const patch of [{topics:[]},{topics:['same','SAME']},{topics:Array(6).fill('x'),mode:'buttons'},{questions:Array(5).fill('hello')},{limit:6},{cooldown:9},{requiredRole:'@everyone'},{claimLimit:51},{opens:24},{snippets:['x'.repeat(251)]},{untrusted:'field'}])assert.throws(()=>normalizePolicy({...emptyPolicy(),...patch}),/Invalid panel settings/);
  assert.equal(deskOpen({opens:22,closes:6},Date.UTC(2026,0,1,23)),true);
  assert.equal(deskOpen({opens:22,closes:6},Date.UTC(2026,0,1,6)),false);
  assert.equal(deskOpen({opens:8,closes:17},Date.UTC(2026,0,1,17)),false);
  assert.equal(deskOpen({opens:0,closes:0},0),true);
  assert.equal(panel('default',policy).components[0].toJSON().components[0].custom_id,'ct:open:topic1');
});
test('custom panel button opens questions; role and support hours are rechecked at submission',async t=>{
  const {store}=storeFixture(t);
  store.change(d=>{d.guilds[G]={next:1,staff:STAFF,panel:PANEL,policy};});
  const replies=[],sent=[],created=[],channels=new Map();let hasRole=false;
  const member={roles:{cache:{has:()=>hasRole}}};
  const guild={id:G,members:{fetch:async()=>member},roles:{fetch:async()=>({id:STAFF})},channels:{fetch:async x=>channels.get(x),create:async options=>{
    const channel={id:id(80+created.length),url:'https://discord.com/channels/'+G+'/'+id(80+created.length),send:async m=>sent.push(m)};
    channels.set(channel.id,channel);created.push(options);return channel;
  }}};
  const i={guildId:G,guild,client:{user:{id:BOT}},user:{id:OWNER},member:{roles:[ROLE]},customId:'ct:open:topic1',message:{id:PANEL},showModal:async m=>replies.push(m.toJSON()),reply:async x=>replies.push(x),editReply:async x=>replies.push(x),fields:{getTextInputValue:k=>k==='summary'?'My access is broken':'Example answer'}};
  await showOpen(i,store);
  assert.equal(replies[0].custom_id,'ct:new:topic1:'+PANEL);
  assert.equal(replies[0].components.length,3);
  await assert.rejects(open(i,store,'topic1',PANEL,new Map()),/required server role/);assert.equal(created.length,0);
  hasRole=true;await open(i,store,'topic1',PANEL,new Map());
  assert.equal(sent[0].embeds[0].toJSON().fields.length,2);
  const ticket=Object.values(store.data.tickets)[0];assert.equal(ticket.topicLabel,'Access issues');assert.equal(ticket.priority,'high');
  assert.equal(ticket.claimLimit,1);assert.ok(created[0].permissionOverwrites.find(x=>x.id===G).deny.includes(P.ViewChannel));
  await assert.rejects(open(i,store,'topic1',PANEL,new Map()),/Please wait/);
  store.change(d=>{d.guilds[G].policy={...policy,opens:12,closes:13};d.guilds[G].recentOpen={};});
  const current=new Date().getUTCHours();
  store.change(d=>{d.guilds[G].policy.opens=(current+1)%24;d.guilds[G].policy.closes=(current+2)%24;});
  await assert.rejects(open(i,store,'topic1',PANEL,new Map()),/outside its support hours/);
});
function archiveFixture(t){
  const {store,filename}=storeFixture(t);
  store.change(d=>{d.tickets[CH]=structuredClone(base);d.guilds[G]={next:8};});
  const overwrite=(id,type,allow=0n,deny=0n)=>({id,type,allow:bits(allow),deny:bits(deny)});
  const rolePerms=[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.AttachFiles],botPerms=[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.EmbedLinks,P.AttachFiles,P.ManageChannels,P.ManageRoles];
  const cache=new Collection([[G,overwrite(G,OverwriteType.Role,0n,P.ViewChannel)],[STAFF,overwrite(STAFF,OverwriteType.Role,rolePerms)],[BOT,overwrite(BOT,OverwriteType.Member,botPerms)],[OWNER,overwrite(OWNER,OverwriteType.Member,rolePerms)],[GUEST,overwrite(GUEST,OverwriteType.Member,rolePerms)]]);
  let fail=false,sets=0,deleted=0;const replies=[];
  const channel={id:CH,type:ChannelType.GuildText,topic:'CT:7:'+OWNER,send:async()=>{},delete:async()=>{deleted++;},permissionOverwrites:{cache,set:async values=>{
    sets++;if(fail)throw Error('Discord unavailable');cache.clear();for(const x of values)cache.set(x.id,overwrite(x.id,x.type,x.allow,x.deny));
  }}};
  const guild={id:G,members:{me:{id:BOT},fetch:async()=>({permissions:bits(0n),roles:{cache:{has:r=>r===STAFF}}})},roles:{fetch:async()=>({id:STAFF})},channels:{fetch:async()=>channel}};
  const i=(user=ACTOR,staff=true)=>({guildId:G,guild,channelId:CH,user:{id:user},member:{roles:staff?[STAFF]:[]},memberPermissions:bits(0n),options:{getString:()=> 'Resolved'},editReply:async a=>replies.push(a)});
  return {store,filename,i,cache,channel,replies,fail:v=>{fail=v;},sets:()=>sets,deleted:()=>deleted};
}
test('archive is staff-only, hides owner and guests, survives restart, permits rating and reopen',async t=>{
  const f=archiveFixture(t);
  await assert.rejects(action(f.i(OWNER,false),f.store,'archive',new Map()),/Only support staff/);
  assert.equal(f.sets(),0);
  await action(f.i(),f.store,'archive',new Map());
  assert.equal(f.deleted(),0);
  for(const x of [OWNER,GUEST])assert.ok(f.cache.get(x).deny.has(P.ViewChannel));
  assert.ok(f.cache.get(STAFF).allow.has(P.ViewChannel));
  const restarted=new Store(f.filename);
  assert.ok(restarted.data.tickets[CH].archivedAt);
  assert.equal(summarize(restarted.data.tickets,G,()=>true).open,0);
  assert.equal(rate(restarted.data,G,GUEST,7,5),false);assert.equal(rate(restarted.data,G2,OWNER,7,5),false);
  restarted.change(d=>assert.equal(rate(d,G,OWNER,7,4),true));
  assert.equal(rate(restarted.data,G,OWNER,7,5),false);
  assert.equal(metrics(restarted.data,G).averageRating,4);
  await action(f.i(),restarted,'reopen',new Map());
  for(const x of [OWNER,GUEST])assert.ok(f.cache.get(x).allow.has(P.ViewChannel));
  assert.equal(restarted.data.tickets[CH].archivedAt,undefined);
  assert.equal(metrics(restarted.data,G).resolved,0);
});
test('archive fails safely on unknown overwrites and network errors; pending retry blocks other actions',async t=>{
  const f=archiveFixture(t);
  f.cache.set(OTHER,{id:OTHER,allow:bits(P.ViewChannel),deny:bits(),type:OverwriteType.Role});
  await assert.rejects(action(f.i(),f.store,'archive',new Map()),/Unexpected channel permissions/);
  assert.equal(f.sets(),0);f.cache.delete(OTHER);f.fail(true);
  await assert.rejects(action(f.i(),f.store,'archive',new Map()),/Discord did not confirm/);
  const restarted=new Store(f.filename);
  assert.equal(restarted.data.tickets[CH].archiveTransition,'archive');
  await assert.rejects(action(f.i(),restarted,'claim',new Map()),/permission change is incomplete/);
  f.fail(false);await action(f.i(),restarted,'archive',new Map());
  assert.equal(restarted.data.tickets[CH].archiveTransition,undefined);
});
test('ratings and resolution records are tenant scoped, bounded, and do not count the same archive twice',()=>{
  const data={tickets:{}};
  const now=Date.now();
  recordClose(data,base,ACTOR,now,'archived');assert.equal(rate(data,G,OWNER,7,5,now),true);
  recordClose(data,base,ACTOR,now+100,'closed');
  assert.equal(metrics(data,G,now+100).resolved,1);assert.equal(metrics(data,G,now+100).averageRating,5);
  assert.equal(metrics(data,G2).resolved,0);
  for(let n=10;n<10+HISTORY_LIMIT+1;n++)recordClose(data,{...base,number:n},ACTOR,now+n);
  assert.equal(Object.keys(data.closedTickets[G]).length,HISTORY_LIMIT);
  assert.equal(rate(data,G,OWNER,10,5,now+8*86400000),false);
});
test('HTML transcripts are escaped and do not load outside assets or scripts',()=>{
  const output=htmlTranscript('<script>alert("unsafe")</script><img src=https://evil.test/a>&');
  assert.match(output,/&lt;script&gt;alert\(&quot;unsafe&quot;\)&lt;\/script&gt;/);
  assert.doesNotMatch(output,/<script|<img/i);assert.match(output,/default-src 'none'/);
});
test('dashboard adapter refuses foreign-guild and expired-session archive requests',async t=>{
  const f=archiveFixture(t), guild=f.i().guild;
  guild.roles.fetch=async()=>({id:STAFF});
  guild.members.fetch=async()=>({permissions:bits(P.Administrator),roles:{cache:{has:()=>true}}});
  const adapter=discordDashboardAdapter({isReady:()=>true,guilds:{fetch:async()=>guild}},f.store,(_id,job)=>job(),G);
  f.store.change(d=>{d.tickets[OTHER]={...base,guild:G2,channel:OTHER};});
  await assert.rejects(adapter.ticketAction(guild,{guildId:G,userId:ACTOR},{channel:OTHER,action:'archive',reason:'Resolved'},()=>{}),/not available/);
  let count=0;await assert.rejects(adapter.ticketAction(guild,{guildId:G,userId:ACTOR},{channel:CH,action:'archive',reason:'Resolved'},()=>{if(++count===2)throw Error('Expired');}),/Expired/);
  assert.equal(f.sets(),0);assert.equal(f.store.data.tickets[CH].archiveTransition,undefined);
  await adapter.ticketAction(guild,{guildId:G,userId:ACTOR},{channel:CH,action:'archive',reason:'Resolved'},()=>{});
  assert.ok(f.store.data.tickets[CH].archivedAt);
});
