'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {cmd,showFaq,routeFaq}=require('../index');
const {MessageFlags}=require('discord.js');
const {FAQ_TOPICS,faqOrigin,lookupFaq}=require('../ticket-faq');
const origin='https://support.veyra.example';
const topic='open-ticket';
const allowed='https://cerberustickets.wispbyte.app/#commands';
const question=FAQ_TOPICS[topic].question;
const body=(extra={})=>({version:'1',matched:true,question,answer:'Pick an option on the public support panel.',sources:[{title:'Command guide',url:allowed}],...extra});
const json=data=>Response.json(data);
test('FAQ slash choices send only the six predefined questions without identifiers',async()=>{
  const faq=cmd.toJSON().options.find(o=>o.name==='faq');
  assert.deepEqual(faq.options[0].choices.map(o=>o.value),Object.keys(FAQ_TOPICS));
  assert.equal(faq.options[0].required,true);
  for(const id of Object.keys(FAQ_TOPICS)){
    const result=await lookupFaq(id,origin,{fetchFn:async(url,opts)=>{
      assert.equal(String(url),origin+'/v1/lookup');
      assert.equal(opts.method,'POST');
      assert.equal(opts.credentials,'omit');
      assert.equal(opts.redirect,'error');
      assert.deepEqual(Object.keys(opts.headers),['Accept','Content-Type']);
      assert.deepEqual(JSON.parse(opts.body),{question:FAQ_TOPICS[id].question});
      return json(body({question:FAQ_TOPICS[id].question}));
    }});
    assert.deepEqual(result?.sources,[allowed]);
  }
  for(const q of ['Please inspect my ticket','constructor','__proto__','music-lavalink']){
    const result=await lookupFaq(q,origin,{fetchFn:()=>assert.fail('Unexpected HTTP request')});
    assert.equal(result,null);
  }
});
test('FAQ treats non-public, path-bearing, and non-HTTPS origins as disabled configuration',()=>{
  assert.equal(faqOrigin('  '),null);
  assert.equal(faqOrigin(origin+'/'),origin);
  for(const v of ['http://example.com','https://127.0.0.1','https://[::1]','https://example.com:8443','https://example.com/path',
    'https://user:pass@example.com','https://example.com?a=b','https://example.com/#x','https://discord.local'])
    assert.throws(()=>faqOrigin(v),/HTTPS origin|public DNS name/);
});
test('FAQ does not render unvetted links or Discord mentions',async()=>{
  const result=await lookupFaq(topic,origin,{fetchFn:async()=>json(body({
    answer:'@everyone [click me](https://untrusted.example/link) <@987654>.',
    sources:[{url:'https://evil.example/'},{url:'https://github.com/other/repository'},{url:allowed},
      {url:'https://github.com/lowtidecoder/Veyra-AI#run-with-docker'},{url:origin+'/docs/faq'}],
  }))});
  assert.ok(!result.answer.includes('@')&&!result.answer.includes('https:'));
  assert.deepEqual(result.sources,[allowed,'https://github.com/lowtidecoder/Veyra-AI#run-with-docker']);
});
test('FAQ fails closed on invalid, redirect, and oversized responses',async()=>{
  for(const make of [
    ()=>json(body({matched:false})),
    ()=>json(body({question:'different question'})),
    ()=>json(body({version:'2'})),
    ()=>json(body({answer:'x'.repeat(18_000)})),
    ()=>new Response('{}',{headers:{'content-type':'text/plain'}}),
    ()=>new Response('',{status:302,headers:{location:'https://elsewhere.example/'}}),
    ()=>new Response('',{status:429}),
  ])assert.equal(await lookupFaq(topic,origin,{fetchFn:async()=>make()}),null);
});
test('FAQ enforces a deadline even before the API responds',async()=>{
  let signal;
  const result=await lookupFaq(topic,origin,{timeoutMs:20,fetchFn:(_,options)=>{
    signal=options.signal;
    return new Promise(()=>{});
  }});
  assert.equal(result,null);
  assert.equal(signal.aborted,true);
});
test('FAQ Discord handler only hands the chosen public topic to transport',async()=>{
  const replies=[];
  const i={options:{getString:()=>topic},get guild(){assert.fail('No guild data');},
    get channel(){assert.fail('No channel data');},get user(){assert.fail('No user data');},
    editReply:async r=>replies.push(r)};
  await showFaq(i,null,()=>assert.fail('Disabled should not call the API'));
  assert.match(replies[0].content,/not enabled/);
  await showFaq(i,origin,async(...args)=>{
    assert.deepEqual(args,[topic,origin]);return {answer:'A vetted answer',sources:[allowed]};
  });
  assert.deepEqual(replies[1].allowedMentions,{parse:[]});
  assert.equal(replies[1].embeds[0].toJSON().color,0x66e8c8);
  assert.equal(replies[1].embeds[0].toJSON().footer.text,'Veyra Public Support · Public FAQ only');
  assert.match(replies[1].embeds[0].toJSON().fields[0].value,/#commands/);
});

test('FAQ routing defers privately and does not handle other commands',async()=>{
  const calls=[];
  let subcommand='help', chosen=topic;
  const i={isChatInputCommand:()=>true,commandName:'ticket',
    options:{getSubcommand:()=>subcommand,getString:(name,required)=>{assert.equal(name,'topic');assert.equal(required,true);return chosen;}},
    deferReply:async r=>calls.push(['defer',r]),editReply:async r=>calls.push(['edit',r]),
    get guild(){assert.fail('Do not access guild data');},get user(){assert.fail('Do not access user data');},get channel(){assert.fail('Do not access channel data');}};
  const lookup=async (...args)=>{calls.push(['lookup',args]);return {answer:'Public help text.',sources:[allowed]};};
  assert.equal(await routeFaq(i,origin,lookup),false);
  assert.deepEqual(calls,[]);
  subcommand='faq';
  assert.equal(await routeFaq(i,origin,lookup),true);
  assert.deepEqual(calls.map(x=>x[0]),['defer','lookup','edit']);
  assert.equal(calls[0][1].flags,MessageFlags.Ephemeral);
  assert.deepEqual(calls[0][1].allowedMentions,{parse:[]});
  assert.deepEqual(calls[1][1],[topic,origin]);
  calls.length=0;
  chosen='constructor';
  assert.equal(await routeFaq(i,origin,()=>assert.fail('Invalid topic must not call the API')),true);
  assert.deepEqual(calls.map(x=>x[0]),['defer','edit']);
  assert.match(calls[1][1].content,/listed public FAQ topics/);
  calls.length=0;
  chosen=topic;
  assert.equal(await routeFaq(i,origin,async()=>{throw Error('provider down');}),true);
  assert.match(calls[1][1].content,/temporarily unavailable/);
});
