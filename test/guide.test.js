'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ButtonStyle,ChannelType,Collection,PermissionsBitField}=require('discord.js');
const {cmd,showCheck,showHelp}=require('../index');
const P=PermissionsBitField.Flags;
const bits=(...v)=>new PermissionsBitField(v);
const err=code=>Object.assign(Error('Discord response'),{code});

function setup({admin=true,panel=null}={}) {
  const calls=[],replies=[];
  const bot={id:'bot',permissions:bits(P.Administrator)};
  const guild={id:'guild',members:{me:bot}};
  const text=id=>({id,type:ChannelType.GuildText,permissionsFor:()=>bot.permissions});
  const chan=text('desk');
  chan.messages={fetch:async options=>{
    calls.push(['message',options]);
    return {author:{id:bot.id},components:[{components:[{customId:'ct:open'}]}]};
  }};
  const category={...text('category'),type:ChannelType.GuildCategory};
  const log=text('logs');
  log.permissionOverwrites={cache:new Collection([
    [guild.id,{id:guild.id,deny:bits(P.ViewChannel),allow:bits()}],
    ['staff',{id:'staff',deny:bits(),allow:bits(P.ViewChannel)}],
  ])};
  const channels=new Map([[chan.id,chan],[category.id,category],[log.id,log]]);
  guild.channels={fetch:async id=>{calls.push(['channel',id]);return channels.get(id)??null;}};
  guild.roles={fetch:async id=>{calls.push(['role',id]);return {id,managed:false};}};
  const i={guild,guildId:guild.id,memberPermissions:bits(...(admin?[P.Administrator]:[])),
    options:{getString:()=>panel},editReply:async payload=>replies.push(payload)};
  const conf={staff:'staff',panel:'bot-panel-post',channel:chan.id,category:category.id,log:log.id};
  const store={data:{guilds:{[guild.id]:{...conf,namedPanels:{appeals:{...conf,panel:'appeals-post'}}}},get tickets(){throw Error('Never read ticket data');}},
    change:()=>{throw Error('Never mutate ticket data');}};
  return {i,store,bot,log,chan,channels,calls,replies};
}
test('registered help covers every registered ticket subcommand',async()=>{
  const {i,replies}=setup({admin:false});
  await showHelp(i);
  const guide=replies[0].embeds[0].toJSON();
  const document=guide.fields.map(x=>x.value).join('\n');
  for(const {name} of cmd.toJSON().options)assert.ok(document.includes('`/ticket '+name+'`'),name);
  assert.match(guide.description,/one ticket/);
  assert.equal(guide.url,'https://cerberus-tickets.pages.dev/');
  const button=replies[0].components[0].toJSON().components[0];
  assert.equal(button.style,ButtonStyle.Link);
  assert.equal(button.url,guide.url);
  assert.equal(button.label,'Cerberus Tickets website');
  assert.equal(button.custom_id,undefined);

  assert.deepEqual(replies[0].allowedMentions,{parse:[]});
});
test('diagnostics do not touch Discord for non-admins',async()=>{
  const f=setup({admin:false});
  await assert.rejects(showCheck(f.i,f.store),/Only server administrators/);
  assert.deepEqual(f.calls,[]);
});
test('diagnostics inspect only the chosen named panel and its configured resources',async()=>{
  const f=setup({panel:'appeals'});
  await showCheck(f.i,f.store);
  assert.match(f.replies[0].content,/Panel check: appeals/);
  assert.match(f.replies[0].content,/Support panel message exists/);
  assert.match(f.replies[0].content,/privacy and attachment checks/);
  assert.deepEqual(f.calls.filter(([type])=>type==='message'),[['message',{message:'appeals-post',force:true,cache:false}]]);
});
test('diagnostics flag missing message and category, and unsafe logs',async()=>{
  const f=setup();
  f.chan.messages.fetch=async()=>{throw err(10008);};
  f.channels.delete('category');
  f.log.permissionOverwrites.cache.set('bad',{id:'bad',deny:bits(),allow:bits(P.ViewChannel)});
  await showCheck(f.i,f.store);
  assert.match(f.replies[0].content,/Support panel message is missing/);
  assert.match(f.replies[0].content,/Ticket category is missing/);
  assert.match(f.replies[0].content,/Logs fail privacy/);
});
test('diagnostics report bot permissions and avoid fetching messages it cannot read',async()=>{
  const f=setup();
  f.bot.permissions=bits(P.ViewChannel);
  await showCheck(f.i,f.store);
  assert.match(f.replies[0].content,/missing server permissions/);
  assert.match(f.replies[0].content,/cannot view, post embeds or read history/);
  assert.ok(!f.calls.some(([type])=>type==='message'));
});
