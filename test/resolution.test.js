'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Collection, ChannelType, PermissionsBitField}=require('discord.js');
const {action,cmd}=require('../index');
const {Store}=require('../state');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const guildId='200000000000000001', channelId='200000000000000002', owner='200000000000000003';
const staff='200000000000000004', logId='200000000000000005', msgId='200000000000000006';
const P=PermissionsBitField.Flags;

function fixture(t,{log=false,archiveError=false}={}) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ct-resolution-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'tickets.json'), store=new Store(file);
  store.change(d=>{d.tickets[channelId]={number:7,guild:guildId,channel:channelId,owner,staff,log:log?logId:null,kind:'support',createdAt:Date.now(),guests:[]};});
  const out={post:[],reply:[],archive:[],deleted:0,edits:0}, sameMessage={id:msgId,edit:async()=>{out.edits++;}};
  const channel={id:channelId,topic:'CT:7:'+owner,
    send:async input=>{out.post.push(input);return {...sameMessage,delete:async()=>{}};},
    messages:{fetch:async()=>new Collection()},delete:async()=>{out.deleted++;}};
  const logs={id:logId,type:ChannelType.GuildText,permissionsFor:()=>new PermissionsBitField(Object.values(P)),
    permissionOverwrites:{cache:new Collection([[guildId,{deny:new PermissionsBitField(P.ViewChannel),allow:new PermissionsBitField()}]])},
    send:async result=>{if(archiveError)throw Error('test archive failure');out.archive.push(result);}};
  const i=(userId,roles=[],message=sameMessage,reason='Fixed the permissions')=>({
    user:{id:userId},channelId,guildId,member:{roles},memberPermissions:new PermissionsBitField(),
    message,options:{getString:()=>reason},editReply:async response=>{out.reply.push(response);},
    guild:{id:guildId,channels:{fetch:async id=>id===channelId?channel:logs},members:{me:{id:'200000000000000007'}}},
  });
  return {file,store,out,i};
}

test('resolution command is registered with a bounded, required reason; only staff may ask',async t=>{
  const {store,out,i}=fixture(t);
  const option=cmd.toJSON().options.find(x=>x.name==='resolve').options[0];
  assert.deepEqual([option.name,option.required,option.max_length],['reason',true,400]);
  await assert.rejects(action(i(owner),store,'resolve',new Map()),/Only support staff/);
  assert.equal(out.post.length,0);
  const staffI=i('200000000000000008',[staff]);
  await action(staffI,store,'resolve',new Map());
  assert.match(out.post[0].content,/Fixed the permissions/);
  assert.deepEqual(out.post[0].allowedMentions,{parse:[]});
  assert.equal(out.deleted,0);
  await assert.rejects(action(staffI,store,'resolve',new Map()),/already waiting/);
  assert.equal(out.post.length,1);
});

test('opener-only buttons require the right message and survive restart; Keep open consumes the request',async t=>{
  const {file,store,out,i}=fixture(t);
  const staffI=i('200000000000000008',[staff]);
  await action(staffI,store,'resolve',new Map());
  const restarted=new Store(file), req=restarted.data.tickets[channelId].resolution;
  const buttons=out.post[0].components[0].toJSON().components;
  assert.deepEqual(buttons.map(b=>b.custom_id),['ct:resolve-yes:'+req.id,'ct:resolve-no:'+req.id]);
  await assert.rejects(action(staffI,restarted,'resolve-yes',new Map(),req.id),/original ticket opener/);
  await assert.rejects(action(i(owner,[],{id:'different'}),restarted,'resolve-yes',new Map(),req.id),/expired or was already answered/);
  await action(i(owner),restarted,'resolve-no',new Map(),req.id);
  assert.equal(out.edits,1);
  assert.equal(out.deleted,0);
  assert.equal(new Store(file).data.tickets[channelId].resolution,undefined);
  await assert.rejects(action(i(owner),restarted,'resolve-yes',new Map(),req.id),/expired or was already answered/);
});

test('an expired request does not close the ticket, and the opener can accept a new one with no transcript configured',async t=>{
  const {store,out,i}=fixture(t);
  const staffI=i('200000000000000008',[staff]);
  await action(staffI,store,'resolve',new Map());
  const old=store.data.tickets[channelId].resolution;
  store.change(d=>{d.tickets[channelId].resolution.expires=Date.now()-1;});
  await assert.rejects(action(i(owner),store,'resolve-yes',new Map(),old.id),/expired/);
  assert.equal(out.deleted,0);
  await action(staffI,store,'resolve',new Map());
  const fresh=store.data.tickets[channelId].resolution;
  assert.notEqual(fresh.id,old.id);
  await action(i(owner),store,'resolve-yes',new Map(),fresh.id);
  assert.equal(out.deleted,1);
  assert.equal(out.archive.length,0);
  assert.equal(store.data.tickets[channelId],undefined);
});

test('accepted request includes reason in private transcript before closure',async t=>{
  const {store,out,i}=fixture(t,{log:true});
  await action(i('200000000000000008',[staff]),store,'resolve',new Map());
  await action(i(owner),store,'resolve-yes',new Map(),store.data.tickets[channelId].resolution.id);
  assert.equal(out.deleted,1);
  assert.match(out.archive[0].files[0].attachment.toString(),/Resolution reason: Fixed the permissions/);
  assert.doesNotMatch(out.archive[0].content,/Fixed the permissions/);
});

test('archive failure leaves the ticket and the same request intact for a safe retry',async t=>{
  const {store,out,i}=fixture(t,{log:true,archiveError:true});
  await action(i('200000000000000008',[staff]),store,'resolve',new Map());
  const {id}=store.data.tickets[channelId].resolution;
  await assert.rejects(action(i(owner),store,'resolve-yes',new Map(),id),/test archive failure/);
  assert.equal(out.deleted,0);
  assert.equal(store.data.tickets[channelId].resolution.id,id);
});
