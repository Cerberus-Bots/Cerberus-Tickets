'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {exportTranscript}=require('../ticket-export');
function fixture(){
 const ticket={log:'log',staff:'staff',owner:'owner',createdAt:150000,number:7,kind:'report'};
 const sent=[],reply=[],deleted=[];
 const channel={id:'ticket',permissionsFor:()=>({has:()=>true}),delete:()=>deleted.push(1)};
 const store={data:{tickets:{ticket}},change:fn=>fn(store.data)};
 const i={guild:{members:{me:{id:'bot'}}},member:{},user:{id:'user'},editReply:async a=>reply.push(a)};
 const dependencies={fetchChannel:async()=>({send:async a=>sent.push(a)}),safeLog:()=>true,
  fetchHistory:async()=>({rows:[],truncated:false}),failure:msg=>{throw Error(msg);},now:()=>150000};
 return {i,store,ticket,channel,dependencies,sent,reply,deleted};
}
test('snapshot exports only to private staff logs, leaves the ticket open, and avoids duplicate exports',async()=>{
 const f=fixture();
 const args=[f.i,f.store,f.ticket,f.channel,f.dependencies];
 await exportTranscript(...args);
 assert.equal(f.deleted.length,0);
 assert.equal(f.sent.length,1);
 assert.equal(f.sent[0].files[0].name,'ticket-7-snapshot.txt');
 assert.deepEqual(f.sent[0].allowedMentions,{parse:[]});
 assert.match(f.reply[0].content,/still open/);
 await assert.rejects(()=>exportTranscript(...args),/just exported/);
 assert.equal(f.sent.length,1);
});
test('a revoked log channel or inaccessible ticket prevents an export',async()=>{
 const f=fixture();let remaining=1;
 f.dependencies.safeLog=()=>remaining-->0;
 const args=[f.i,f.store,f.ticket,f.channel,f.dependencies];
 await assert.rejects(()=>exportTranscript(...args),/permissions changed/);
 assert.equal(f.sent.length,0);
 assert.equal(f.ticket.lastExportedAt,undefined);
 f.channel.permissionsFor=()=>({has:()=>false});
 await assert.rejects(()=>exportTranscript(...args),/do not have access/);
 assert.equal(f.sent.length,0);
});
