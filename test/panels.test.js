'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ChannelType,PermissionsBitField,Collection,MessageFlags}=require('discord.js');
const {acceptsGuild,showOpen,showPanels,setup,open,publishPanel}=require('../index');
const {showQueue}=require('../ticket-queue');
const {validSlug,mayAddPanel,MAX_NAMED_PANELS}=require('../panels');
const P=PermissionsBitField.Flags;
const n=x=>String(100000000000000000n+BigInt(x));
const make=()=>{
  const guildId=n(1), bot={id:n(2),permissions:new PermissionsBitField(P.Administrator)};
  const roles=new Map([3,4,5].map(x=>[n(x),{id:n(x),managed:false}]));
  const channels=new Map(), sent=[], created=[];
  const store={data:{guilds:{[guildId]:{staff:n(3),category:null,log:null,panel:n(9),next:41}},tickets:{}},change(fn){fn(this.data);}};
  const guild={id:guildId,members:{me:bot},roles:{fetch:async x=>roles.get(x)},channels:{
    fetch:async id=>id?channels.get(id)||null:channels,
    create:async opts=>{
      const id=n(80+created.length), channel={id,type:ChannelType.GuildText,topic:opts.topic,url:'https://discord.com/channels/'+guildId+'/'+id,
        send:async()=>{},permissionsFor:m=>({has:()=>opts.permissionOverwrites.some(x=>x.id===m.id)})};
      channels.set(id,channel);created.push(opts);return channel;
    } }};
  const text=id=>({id,type:ChannelType.GuildText,permissionsFor:()=>bot.permissions,send:async opts=>{
    const mid=n(20+sent.length),msg={id:mid,url:'https://discord.com/channels/'+guildId+'/'+id+'/'+mid,delete:async()=>{}};
    sent.push({msg,opts});return msg;
  }});
  for(const x of [10,11,12,13,14])channels.set(n(x),text(n(x)));
  for(const x of [6,7])channels.set(n(x),{id:n(x),type:ChannelType.GuildCategory,permissionsFor:()=>bot.permissions});
  function secureLog(x,staff){
    const c=channels.get(n(x));
    c.permissionOverwrites={cache:new Collection([[guildId,{id:guildId,deny:new PermissionsBitField(P.ViewChannel),allow:new PermissionsBitField(0n)}],[staff,{id:staff,deny:new PermissionsBitField(0n),allow:new PermissionsBitField(P.ViewChannel)}]])};
    return c;
  }
  function interaction(x,{staff,channel,panel,category,log,admin=false}={}){
    const replies=[];
    const i={guild,guildId,client:{user:bot},user:{id:n(x)},member:{id:n(x)},memberPermissions:new PermissionsBitField(admin?P.Administrator:0n),
      fields:{getTextInputValue:()=> 'A real test reason'},
      options:{getRole:()=>roles.get(n(staff??3)),getString:()=>panel??null,getChannel:k=>channels.get(n({channel:channel??10,category:category??999,logs:log??999}[k]))||null},
      values:['support'],message:{id:n(9)},editReply:async payload=>replies.push(payload),reply:async payload=>replies.push(payload),
      showModal:async m=>replies.push(m.toJSON())};
    return {i,replies};
  }
  return {guild,guildId,store,roles,channels,sent,created,secureLog,interaction};
};
test('legacy default and two named panels route privately with one shared counter',async()=>{
  const f=make();
  const billingLog=f.secureLog(13,n(4)), appealLog=f.secureLog(14,n(5));
  const setupB=f.interaction(60,{admin:true,staff:4,channel:10,panel:'billing',category:6,log:13});
  const setupA=f.interaction(60,{admin:true,staff:5,channel:11,panel:'appeals',category:7,log:14});
  await setup(setupB.i,f.store);
  await setup(setupA.i,f.store);
  const [billing,appeals]=f.sent.map(s=>s.msg.id);
  assert.equal(f.store.data.guilds[f.guildId].panel,n(9));
  const legacy=f.interaction(61), member1=f.interaction(62), member2=f.interaction(63);
  await showOpen(legacy.i,f.store);
  assert.equal(legacy.replies[0].custom_id,'ct:new:support:'+n(9));
  const cooldown=new Map();
  await open(legacy.i,f.store,'support',n(9),cooldown);
  await open(member1.i,f.store,'support',billing,cooldown);
  await assert.rejects(open(member1.i,f.store,'support',appeals,cooldown),/already have a ticket/);
  await open(member2.i,f.store,'support',appeals,cooldown);
  const rows=Object.values(f.store.data.tickets);
  assert.deepEqual(rows.map(t=>[t.number,t.panel,t.staff,t.log]),[
    [41,'default',n(3),null],[42,'billing',n(4),billingLog.id],[43,'appeals',n(5),appealLog.id],
  ]);
  assert.deepEqual(f.created.map(c=>c.parent),[undefined,n(6),n(7)]);
  for(const [index,c] of f.created.entries()){
    assert.ok(c.permissionOverwrites.find(o=>o.id===f.guildId).deny.includes(P.ViewChannel));
    assert.ok(c.permissionOverwrites.find(o=>o.id===rows[index].staff).allow.includes(P.ViewChannel));
  }
  const namedStaff=f.interaction(4);
  await showQueue(namedStaff.i,f.store,{isAdmin:()=>false,isStaff:(i,p)=>i.member.id===p.staff});
  assert.match(namedStaff.replies[0].content,/1 open/);
  assert.ok(namedStaff.replies[0].content.includes(n(81)));
  assert.ok(!namedStaff.replies[0].content.includes(n(80))&&!namedStaff.replies[0].content.includes(n(82)));
});
test('republishing either default or a named panel leaves every other panel active',async()=>{
  const f=make();const admin=f.interaction(60,{admin:true});
  const base={staff:f.roles.get(n(4)),channel:f.channels.get(n(10))};
  const a=await publishPanel(f.guild,f.store,{...base,slug:'first'});
  const b=await publishPanel(f.guild,f.store,{...base,slug:'second'});
  const b2=await publishPanel(f.guild,f.store,{...base,slug:'second'});
  const stale=f.interaction(70); stale.i.message.id=b.id;
  await showOpen(stale.i,f.store);
  assert.match(stale.replies[0].content,/replaced/);
  assert.equal(stale.replies[0].flags,MessageFlags.Ephemeral);
  await assert.rejects(open(stale.i,f.store,'support',b.id,new Map()),/no longer active/);
  const defaultMsg=await publishPanel(f.guild,f.store,base); // dashboard calls this without slug.
  const conf=f.store.data.guilds[f.guildId];
  assert.equal(conf.panel,defaultMsg.id);
  assert.equal(conf.namedPanels.first.panel,a.id);
  assert.equal(conf.namedPanels.second.panel,b2.id);
  assert.equal(conf.next,41);
  await showPanels(admin.i,f.store);
  for(const msg of [a,b2,defaultMsg])assert.ok(admin.replies[0].content.includes(msg.url));
  await assert.rejects(showPanels(stale.i,f.store),/administrators/);
  await assert.rejects(publishPanel(f.guild,f.store,{...base,slug:'Bad Name'}),/1–24 lowercase/);
});
test('panel cap keeps the full admin list under the Discord limit',()=>{
  assert.equal(validSlug('a'.repeat(24)),true);
  assert.equal(validSlug('a'.repeat(25)),false);
  assert.equal(validSlug('--no'),false);
  const namedPanels=Object.fromEntries(Array.from({length:MAX_NAMED_PANELS},(_,i)=>['slug'+i,{panel:n(i+55)}]));
  assert.equal(mayAddPanel({namedPanels},'new'),false);
  assert.equal(mayAddPanel({namedPanels},'slug0'),true);
  assert.equal(mayAddPanel({namedPanels},'default'),true);
  assert.ok((MAX_NAMED_PANELS+1)*145+30<2000);
});

test('one-guild configuration rejects cached interactions from every other guild without changing universal mode',()=>{
  const inGuild=guildId=>({guildId,inCachedGuild:()=>true});
  assert.equal(acceptsGuild(inGuild(n(1)),n(1)),true);
  assert.equal(acceptsGuild(inGuild(n(2)),n(1)),false);
  assert.equal(acceptsGuild(inGuild(n(2)),undefined),true);
  assert.equal(acceptsGuild({inCachedGuild:()=>false},undefined),false);
});
test('Discord panel setup rejects active ticket channels and does not post or persist a panel',async()=>{
  const f=make();
  const member=f.interaction(61);
  await open(member.i,f.store,'support',n(9),new Map());
  const before=structuredClone(f.store.data);
  await assert.rejects(setup(f.interaction(60,{admin:true,channel:80,panel:'unsafe'}).i,f.store),/not active ticket channels/);
  await assert.rejects(setup(f.interaction(60,{admin:true,channel:10,log:80,panel:'unsafe'}).i,f.store),/not active ticket channels/);
  assert.equal(f.sent.length,0);
  assert.deepEqual(f.store.data,before);
  await setup(f.interaction(60,{admin:true,channel:10,panel:'legitimate'}).i,f.store);
  assert.equal(f.sent.length,1);
});
