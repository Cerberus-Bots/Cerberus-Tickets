'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {PermissionsBitField,Collection}=require('discord.js');
const {action,priorityOf}=require('../index');
const P=PermissionsBitField.Flags;

function fixture({claim='claimant',priority,actor='claimant',actorStaff=true,actorAdmin=false,target='next',targetStaff=true,targetAdmin=false,targetBot=false,targetMissing=false}={}) {
  const t={channel:'channel',guild:'guild',owner:'opener',staff:'staff',kind:'support',number:42,guests:[],claim};
  if(priority!==undefined)t.priority=priority;
  const store={data:{tickets:{channel:t}},change(fn){fn(this.data);}};
  const replies=[],notice=[];let fetchArgs,rolesFetched=false;
  const channel={id:'channel',topic:'CT:42:opener',send:async msg=>{notice.push(msg);}};
  const i={guildId:'guild',channelId:'channel',user:{id:actor},
    memberPermissions:new PermissionsBitField(actorAdmin?P.Administrator:0n),
    member:{roles:{cache:new Collection(actorStaff?[['staff',{}]]:[])}},
    guild:{channels:{fetch:async()=>channel},roles:{fetch:async()=>{rolesFetched=true;}},members:{fetch:async opts=>{
      assert.equal(rolesFetched,true);fetchArgs=opts;
      if(targetMissing)throw Object.assign(Error('Unknown member'),{code:10007});
      return {user:{id:target,bot:targetBot},roles:{cache:new Collection(targetStaff?[['staff',{}]]:[])},permissions:new PermissionsBitField(targetAdmin?P.Administrator:0n)};
    }}},
    options:{getString:()=>priority||'urgent',getUser:()=>({id:target,bot:targetBot})},
    editReply:async msg=>{replies.push(msg);},
  };
  return {t,store,i,replies,notice,run:key=>action(i,store,key,new Map()),fetchArgs:()=>fetchArgs};
}
test('legacy ticket priority is Normal and accessible through status',async()=>{
  const f=fixture({actor:'opener',actorStaff:false});
  await f.run('status');
  assert.match(f.replies[0].content,/Priority: Normal/);
  assert.equal(priorityOf({priority:'unexpected'}),'normal');
});
test('only staff change priority, store normalized value and suppress mentions',async()=>{
  const denied=fixture({actor:'opener',actorStaff:false});
  await assert.rejects(denied.run('priority'),/Only support staff/);
  assert.equal(denied.t.priority,undefined);
  const f=fixture();
  await f.run('priority');
  assert.equal(f.t.priority,'urgent');
  assert.deepEqual(f.notice[0].allowedMentions,{parse:[]});
  await f.run('status');
  assert.match(f.replies.at(-1).content,/Priority: Urgent/);
});
test('only claimant or admin can transfer; preserve original opener and suppress pings',async()=>{
  const denied=fixture({actor:'other-staff'});
  await assert.rejects(denied.run('transfer'),/Only the current claimant/);
  const f=fixture({actor:'admin',actorStaff:false,actorAdmin:true,targetStaff:false,targetAdmin:true});
  await f.run('transfer');
  assert.deepEqual(f.fetchArgs(),{user:'next',force:true,cache:false});
  assert.equal(f.t.claim,'next');
  assert.equal(f.t.owner,'opener');
  assert.deepEqual(f.notice[0].allowedMentions,{parse:[]});
  assert.deepEqual(f.replies[0].allowedMentions,{parse:[]});
});
test('unclaimed tickets and invalid handoff targets are refused without state change',async()=>{
  const inputs=[
    [{claim:null},/has not been claimed/],
    [{target:'claimant'},/already has the claim/],
    [{targetBot:true},/human support staff/],
    [{targetMissing:true},/Choose a human member/],
    [{targetStaff:false},/Choose a human member/],
  ];
  for(const [opts,message] of inputs){
    const f=fixture(opts);
    const original=f.t.claim;
    await assert.rejects(f.run('transfer'),message);
    assert.equal(f.t.claim,original);
    assert.equal(f.notice.length,0);
  }
});
