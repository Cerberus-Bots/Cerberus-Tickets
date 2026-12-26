'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync,existsSync}=require('node:fs');
const {resolve}=require('node:path');
const root=resolve(__dirname,'..');
const read=name=>readFileSync(resolve(root,name),'utf8');

test('public guide navigation and branding are repository-local',()=>{
  const guide=read('README.md');
  const header=guide.slice(0,guide.indexOf('</div>'));
  const links=[...header.matchAll(/href="([^"]+)"/g)].map(([,url])=>url);
  for(const url of links){
    if(url.startsWith('#')){
      const heading=url.slice(1);
      assert.ok([...guide.matchAll(/^## (.+)$/gm)].some(([,title])=>title.toLowerCase().replaceAll(' ','-')===heading),url);
    }else{
      assert.ok(!/^[a-z]+:/i.test(url)&&existsSync(resolve(root,url)),url);
    }
  }
  assert.equal(header.match(/<img src="([^"]+)"/)?.[1],'docs/cerberus-tickets-logo.png');
  const png=readFileSync(resolve(root,'docs/cerberus-tickets-logo.png'));
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.doesNotMatch(guide,/cerberustickets\.wispbyte\.app/);
});

test('listing draft points to the canonical command guide instead of the unavailable host',()=>{
  const launch=read('docs/support-launch.md');
  assert.match(launch,/https:\/\/github\.com\/Cerberus-Bots\/Cerberus-Tickets#commands\b/);
  assert.doesNotMatch(launch,/cerberustickets\.wispbyte\.app/);
});
