'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const os=require('node:os');
const fs=require('node:fs');
const path=require('node:path');
const {Collection,PermissionsBitField,ChannelType}=require('discord.js');
const {cmd,panel,safeLog,isStaff,fetchHistory,open,action}=require('../index');
const {Store,keyedQueue,transcriptText}=require('../state');
const P=PermissionsBitField.Flags;
function mkStore(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cerberus-tickets-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return new Store(path.join(dir,'tickets.json'));
}
test('command and public panel serialize with four topics',()=>{
  const s=cmd.toJSON();
  assert.equal(s.name,'ticket');
  assert.deepEqual(s.options.map(v=>v.name),['help','faq','check','setup','panels','queue','dashboard','status','claim','release','priority','transfer','add','remove','export','resolve','close','archive','reopen','html','rate','staffstats','tag','rename']);
  assert.equal(panel().components[0].toJSON().components[0].options.length,4);
  assert.equal(panel().embeds[0].toJSON().color,0x66e8c8);
  assert.equal(panel().embeds[0].toJSON().footer.text,'Cerberus Tickets · Support desk');
  assert.deepEqual(panel().allowedMentions.parse,[]);
});
test('atomic store survives restart and rejects unreadable state',t=>{
  const store=mkStore(t);
  store.change(d=>{d.guilds.g={next:2};d.tickets.c={number:1};});
  assert.deepEqual(new Store(store.file).data,store.data);
  assert.throws(()=>store.change(d=>{d.guilds.g.next=99;throw Error('abort');}),/abort/);
  assert.equal(store.data.guilds.g.next,2);
  fs.writeFileSync(store.file,'{}');
  assert.throws(()=>new Store(store.file),/Unsupported/);
});
test('guild queue continues in order after failure',async()=>{
  const queue=keyedQueue(), calls=[];
  const first=queue('g',async()=>{calls.push(1);throw Error('first');});
  const second=queue('g',async()=>{calls.push(2);});
  await assert.rejects(first,/first/);
  await second;
  assert.deepEqual(calls,[1,2]);
});
test('transcripts require an explicit @everyone deny and reject unauthorized overwrites',()=>{
  const guild={id:'everyone'},bot={id:'bot'}, staff='staff';
  const allow=new PermissionsBitField(P.ViewChannel),none=new PermissionsBitField(0n);
  const log={type:ChannelType.GuildText,permissionsFor:()=>new PermissionsBitField(P.Administrator),
    permissionOverwrites:{cache:new Collection()}};
  assert.equal(safeLog(log,guild,staff,bot),false);
  log.permissionOverwrites.cache.set('everyone',{id:'everyone',deny:allow,allow:none});
  log.permissionOverwrites.cache.set(staff,{id:staff,deny:none,allow});
  assert.equal(safeLog(log,guild,staff,bot),true);
  log.permissionOverwrites.cache.set('extra',{id:'extra',deny:none,allow});
  assert.equal(safeLog(log,guild,staff,bot),false);
});
test('staff checks role membership or administrator permission',()=>{
  const input=(perms,roles)=>({memberPermissions:new PermissionsBitField(perms),member:{roles:{cache:new Map(roles.map(r=>[r,true]))}}});
  assert.equal(!!isStaff(input(0n,['other']),{staff:'staff'}),false);
  assert.equal(isStaff(input(0n,['staff']),{staff:'staff'}),true);
  assert.equal(isStaff(input(P.Administrator,[]),{staff:'staff'}),true);
});
test('transcript is plain text and history is walked in complete pages',async()=>{
  const messages=Array.from({length:501},(_,n)=>({id:String(501-n),createdTimestamp:501-n,
    author:{id:'u',tag:'person'},content:'message '+(501-n),
    attachments:new Collection(),embeds:[]}));
  const channel={messages:{fetch:async({limit,before})=>new Collection(messages.filter(m=>!before||Number(m.id)<Number(before)).slice(0,limit).map(m=>[m.id,m]))}};
  const {rows,truncated}=await fetchHistory(channel);
  assert.equal(rows.length,500);
  assert.equal(rows[0].id,'2');
  assert.equal(rows.at(-1).id,'501');
  assert.equal(truncated,true);
  const transcript=transcriptText({owner:'u',number:1,kind:'support',createdAt:1},rows,truncated);
  assert.match(transcript,/Only the newest 500 messages/);
  assert.match(transcript,/message 501/);
});
test('opening creates a private channel, rejects a duplicate, and only owner/staff can close',async t=>{
  const store=mkStore(t);
  store.change(d=>{d.guilds.guild={staff:'staff',category:null,log:null,panel:'oldpanel',next:1};});
  let request, channel, removed=false;
  const guild={id:'guild',roles:{fetch:async()=>({id:'staff'})},channels:{
    create:async o=>{request=o;channel={id:'ticketChannel',topic:o.topic,url:'https://discord.example/ticket',send:async payload=>{assert.equal(payload.embeds[0].toJSON().color,0x9af5d7);},delete:async()=>{removed=true;}};return channel;},
    fetch:async()=>channel,
  }};
  const replies=[];
  const i={guild,guildId:'guild',channelId:'ticketChannel',client:{user:{id:'bot'}},
    user:{id:'owner'},member:{roles:{cache:new Collection()}},memberPermissions:new PermissionsBitField(0n),
    fields:{getTextInputValue:()=>'<@everyone> My issue'},editReply:async r=>{replies.push(r);}};
  const cooldown=new Map(), verifies=new Map();
  await open(i,store,'support','oldpanel',cooldown);
  assert.ok(request.permissionOverwrites.find(x=>x.id==='guild').deny.includes(P.ViewChannel));
  assert.equal(Object.keys(store.data.tickets).length,1);
  assert.equal(store.data.guilds.guild.next,2);
  assert.match(replies[0].content,/Your ticket is open/);
  await assert.rejects(open(i,store,'support','oldpanel',cooldown),/already have a ticket/);
  await assert.rejects(action({...i,user:{id:'unrelated'}},store,'close',verifies),/Only the ticket owner or staff/);
  await action(i,store,'close',verifies);
  assert.equal(removed,false);
  const nonce=[...verifies.keys()][0];
  await assert.rejects(action({...i,user:{id:'unrelated'}},store,'confirm',verifies,nonce),/invalid or expired/);
  await action(i,store,'confirm',verifies,nonce);
  assert.equal(removed,true);
  assert.deepEqual(store.data.tickets,{});
});
