'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ChannelType}=require('discord.js');
const {summarize,showQueue}=require('../ticket-queue');
const n=x=>String(100000000000000000n+BigInt(x));
const make=(channel,priority,createdAt,guild=n(1),claim=null)=>({channel:n(channel),priority,createdAt,guild,claim});

test('queue is scoped to visible channels in the selected server, urgent first, stable by age',()=>{
  const tickets=[make(10,undefined,5),make(11,'urgent',20),make(12,'urgent',10),make(13,'bad',0),
    make(14,'urgent',0,n(2)),make(15,'high',0),make(16,'low',0,n(1),n(99))];
  const q=summarize(tickets,n(1),channel=>channel!==n(15));
  assert.deepEqual(q.rows.map(r=>r.channel),[12,11,13,10,16].map(n));
  assert.deepEqual([q.open,q.unclaimed,q.urgent],[5,4,2]);
});
test('queue limits the display to ten without undercounting tickets',()=>{
  const all=Array.from({length:14},(_,i)=>make(i+10,'normal',i));
  const q=summarize(all,n(1),()=>true);
  assert.deepEqual([q.rows.length,q.open,q.unclaimed],[10,14,14]);
});
test('non-staff cannot fetch the queue; permitted staff only see viewable live tickets',async()=>{
  const store={data:{guilds:{[n(1)]:{staff:n(4),panel:n(55)}},tickets:{a:make(10,'urgent',20),b:make(11,'high',2),c:make(12,'low',3)}}};
  let fetched=0;
  const replies=[];
  const i={guildId:n(1),member:{},guild:{channels:{fetch:async()=>{
    fetched++;
    return new Map([[n(10),{type:ChannelType.GuildText,permissionsFor:()=>({has:()=>true})}],
      [n(11),{type:ChannelType.GuildText,permissionsFor:()=>({has:()=>false})}]]);
  }}},editReply:async msg=>replies.push(msg)};
  await showQueue(i,store,{isAdmin:()=>false,isStaff:()=>false});
  assert.equal(fetched,0);
  assert.match(replies[0].content,/Only the server’s support staff/);
  await showQueue(i,store,{isAdmin:()=>false,isStaff:()=>true});
  assert.equal(fetched,1);
  assert.match(replies[1].content,/1 open/);
  assert.ok(replies[1].content.includes(n(10)));
  assert.ok(!replies[1].content.includes(n(11))&&!replies[1].content.includes(n(12)));
  assert.deepEqual(replies[1].allowedMentions,{parse:[]});
});
