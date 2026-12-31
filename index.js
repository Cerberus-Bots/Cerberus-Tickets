'use strict';
require('dotenv').config();
const {
  Client, GatewayIntentBits, Events, ActivityType, PermissionsBitField, OverwriteType, ChannelType,
  SlashCommandBuilder, ButtonBuilder, ButtonStyle, ActionRowBuilder, StringSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, EmbedBuilder, MessageFlags,
} = require('discord.js');
const {Store,keyedQueue,transcriptText,snowflake} = require('./state');
const path = require('node:path');
const {MAX_NAMED_PANELS,validSlug,panelEntries,panelByMessage,mayAddPanel,savePanel}=require('./panels');
const {randomUUID}=require('node:crypto');
const RESOLUTION_MS=24*60*60*1000;
const {showQueue}=require('./ticket-queue');
const {FAQ_TOPICS,faqOrigin,lookupFaq}=require('./ticket-faq');
const {exportTranscript}=require('./ticket-export');
const {version}=require('./package.json');
const {config:dashboardConfig,createDashboard}=require('./dashboard');
const P = PermissionsBitField.Flags;
const opts = {allowedMentions:{parse:[]}};
const privateReply = {...opts,flags:MessageFlags.Ephemeral};
const fail = content => ({content,...opts});
const types = {support:'General support',report:'Report an issue',appeal:'Moderation appeal',billing:'Billing or account support'};
// Profile-matched lantern, teal and mint accents; keep ticket behavior unchanged.
const theme = Object.freeze({desk:0x66e8c8,guide:0xf2cf87,ticket:0x9af5d7,faq:0x66e8c8});
const website = 'https://cerberus-tickets.pages.dev/';
const priorities = Object.freeze({low:'Low',normal:'Normal',high:'High',urgent:'Urgent'});
const priorityOf = t => Object.hasOwn(priorities,t.priority)?t.priority:'normal';
const controls = new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('ct:claim').setLabel('Claim').setStyle(ButtonStyle.Primary),
  new ButtonBuilder().setCustomId('ct:release').setLabel('Release').setStyle(ButtonStyle.Secondary),
  new ButtonBuilder().setCustomId('ct:close').setLabel('Close request').setStyle(ButtonStyle.Danger)
);
const writable = [P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.EmbedLinks,P.AttachFiles];
const rolePerms = [P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.AttachFiles];
const botPerms = [...writable,P.ManageChannels,P.ManageRoles];
const cmd = new SlashCommandBuilder().setName('ticket').setDescription('Cerberus Tickets support desk')
  .setDMPermission(false)
  .addSubcommand(s=>s.setName('help').setDescription('Read the private ticket command and workflow guide'))
  .addSubcommand(s=>s.setName('faq').setDescription('Read a fixed public support FAQ answer privately')
    .addStringOption(o=>o.setName('topic').setDescription('Choose a public support question').setRequired(true)
      .addChoices(...Object.entries(FAQ_TOPICS).map(([value,{label:name}])=>({value,name})))))
  .addSubcommand(s=>s.setName('check').setDescription('Check a panel and the bot’s permissions (Administrator only)')
    .addStringOption(o=>o.setName('panel').setDescription('Panel slug; omit for default').setMinLength(1).setMaxLength(24)))
  .addSubcommand(s=>s.setName('setup').setDescription('Post a support panel (Administrator only)')
    .addRoleOption(o=>o.setName('staff').setDescription('Role that handles tickets').setRequired(true))
    .addChannelOption(o=>o.setName('channel').setDescription('Where to post the support panel').addChannelTypes(ChannelType.GuildText).setRequired(true))
    .addChannelOption(o=>o.setName('category').setDescription('Where to group private tickets').addChannelTypes(ChannelType.GuildCategory))
    .addChannelOption(o=>o.setName('logs').setDescription('Private staff-only text channel for transcripts').addChannelTypes(ChannelType.GuildText))
    .addStringOption(o=>o.setName('panel').setDescription('Lowercase panel slug; omit for default').setMinLength(1).setMaxLength(24)))
  .addSubcommand(s=>s.setName('panels').setDescription('List configured ticket panels and their message links (Administrator only)'))
  .addSubcommand(s=>s.setName('queue').setDescription('Summarize open tickets you can see (staff)'))
  .addSubcommand(s=>s.setName('dashboard').setDescription('Pair with the private staff dashboard (Administrator only)'))
  .addSubcommand(s=>s.setName('status').setDescription('Show the current ticket number, owner, claim and priority'))
  .addSubcommand(s=>s.setName('claim').setDescription('Assign this ticket to yourself (staff)'))
  .addSubcommand(s=>s.setName('release').setDescription('Unassign a claim (claimant or admin)'))
  .addSubcommand(s=>s.setName('priority').setDescription('Set this ticket’s priority (staff)')
    .addStringOption(o=>o.setName('level').setDescription('Priority level').setRequired(true)
      .addChoices(...Object.entries(priorities).map(([value,name])=>({value,name})))))
  .addSubcommand(s=>s.setName('transfer').setDescription('Hand this ticket to another staff member (claimant or admin)')
    .addUserOption(o=>o.setName('member').setDescription('New staff claimant').setRequired(true)))
  .addSubcommand(s=>s.setName('add').setDescription('Add someone to this ticket (staff)')
    .addUserOption(o=>o.setName('member').setDescription('Member to invite').setRequired(true)))
  .addSubcommand(s=>s.setName('remove').setDescription('Remove a guest from this ticket (staff)')
    .addUserOption(o=>o.setName('member').setDescription('Guest to remove').setRequired(true)))
  .addSubcommand(s=>s.setName('export').setDescription('Save a transcript snapshot to private logs (staff)'))
  .addSubcommand(s=>s.setName('resolve').setDescription('Ask the ticket opener if this issue can be closed (staff)')
    .addStringOption(o=>o.setName('reason').setDescription('Reason shown in the private ticket').setRequired(true).setMaxLength(400)))
  .addSubcommand(s=>s.setName('close').setDescription('Preview and confirm closure'));
const helpCmd = new SlashCommandBuilder().setName('help').setDescription('Read the private ticket command and workflow guide').setDMPermission(false);
function panel(slug='default') {
  return {
    embeds:[new EmbedBuilder().setColor(theme.desk).setTitle('🎟️ Cerberus Tickets')
      .setDescription((slug==='default'?'':'**Desk: '+slug+'**\n\n')+'Need a hand? Choose a topic below and tell us what happened. Only you, the support team and any guests staff add can see your ticket. Server administrators can also see it.\n\nNever share passwords, tokens or payment-card details. Staff can retain a transcript if they have enabled logging.').setFooter({text:'Cerberus Tickets · Support desk'})],
    components:[new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('ct:open').setPlaceholder('Choose a support topic').addOptions(Object.entries(types).map(([value,label])=>({value,label}))))],
    ...opts,
  };
}
const tag = t => 'CT:' + t.number + ':' + t.owner;
const acceptsGuild = (i,lockedGuild) => i.inCachedGuild() && (!lockedGuild || i.guildId===lockedGuild);
const isAdmin = i=>i.memberPermissions?.has(P.Administrator) === true;
const isStaff = (i,t)=>isAdmin(i) || i.member.roles?.cache?.has(t.staff) || i.member.roles?.includes?.(t.staff);
function safeLog(channel, guild, staff, bot) {
  if (!channel || channel.type !== ChannelType.GuildText || !channel.permissionsFor(bot)?.has(writable)) return false;
  const overwrites = channel.permissionOverwrites.cache;
  if (!overwrites.get(guild.id)?.deny.has(P.ViewChannel)) return false;
  return !overwrites.some(o=>o.allow.has(P.ViewChannel) && ![staff,bot.id].includes(o.id));
}
const failure = err=>{
  const e = Error(err);
  e.userFacing = true;
  throw e;
};
async function fetchChannel(guild,id) {
  try { return await guild.channels.fetch(id,{force:true}); }
  catch(e) { if (e.code === 10003) return null; throw e; }
}
async function setup(i,store) {
  if (!isAdmin(i)) return failure('Only a server administrator can configure the support desk.');
  const staff=i.options.getRole('staff',true), channel=i.options.getChannel('channel',true);
  const category=i.options.getChannel('category'), log=i.options.getChannel('logs');
  const slug=i.options.getString('panel')??'default';
  const msg=await publishPanel(i.guild,store,{staff,channel,category,log,slug});
  await i.editReply({...fail('Panel **'+slug+'** posted: <'+msg.url+'>. Its previous message no longer accepts new tickets.'),flags:MessageFlags.SuppressEmbeds});
}
async function publishPanel(guild,store,{staff,channel,category,log,slug='default'}) {
  if(!validSlug(slug)) return failure('Panel names must be 1–24 lowercase letters, numbers or hyphens; start and end with a letter or number.');
  if(!mayAddPanel(store.data.guilds[guild.id],slug)) return failure('This server can have '+MAX_NAMED_PANELS+' named panels plus the default. Update an existing panel instead.');
  if (store.data.tickets[channel?.id] || store.data.tickets[log?.id]) return failure('Choose existing panel and log channels that are not active ticket channels.');
  const bot=guild.members.me;
  if (!bot || !staff || channel?.type!==ChannelType.GuildText || (category && category.type!==ChannelType.GuildCategory)) return failure('Choose an existing staff role, text channel and optional category.');
  if (staff.id===guild.id || staff.managed) return failure('Choose a dedicated, non-managed support role, not @everyone.');
  if (!bot.permissions.has(botPerms)) return failure('Check the bot’s server permissions: Manage Channels, Manage Roles, View Channel, Send Messages, Read Message History, Embed Links and Attach Files.');
  if (!channel.permissionsFor(bot)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks])) return failure('I cannot post an embed in that channel.');
  if (category && !category.permissionsFor(bot)?.has([P.ViewChannel,P.ManageChannels])) return failure('I cannot manage channels in that category.');
  if (log?.id===channel.id || (log && !safeLog(log,guild,staff.id,bot))) {
    return failure('Logs must be in a separate staff-only text channel. Explicitly deny View Channel to @everyone and only allow View Channel for the chosen support role and this bot member. The bot also needs Attach Files.');
  }
  const msg=await channel.send(panel(slug));
  try {
    store.change(d=>{
      savePanel(d,guild.id,slug,{staff:staff.id,channel:channel.id,category:category?.id||null,log:log?.id||null,panel:msg.id});
    });
  } catch(e) { await msg.delete().catch(()=>{}); throw e; }
  return msg;
}
async function showPanels(i,store) {
  if (!isAdmin(i)) return failure('Only server administrators can list ticket panels.');
  const entries=panelEntries(store.data.guilds[i.guildId]);
  if(!entries.length) return i.editReply(fail('No ticket panels have been configured. Run /ticket setup first.'));
  const rows=entries.map(([slug,conf])=>conf.channel
    ? '**'+slug+'** · [Open panel message](https://discord.com/channels/'+i.guildId+'/'+conf.channel+'/'+conf.panel+')'
    : '**'+slug+'** · Legacy panel. Repost it with /ticket setup to show its link.');
  return i.editReply({...fail('**Configured ticket panels**\n'+rows.join('\n')),flags:MessageFlags.SuppressEmbeds});
}
function showHelp(i) {
  const guide=new EmbedBuilder().setColor(theme.guide).setTitle('🎟️ Cerberus Tickets · Quick guide').setURL(website)
    .setDescription('To open a ticket, choose a topic on your server’s support panel and describe the issue. Members can open one ticket per server. This help is only visible to you.')
    .addFields(
      {name:'Members',value:'`/help` or `/ticket help` · This guide\n`/ticket faq` · Optional public FAQ\n`/ticket status` · Check priority and assignment\n`/ticket close` · Preview and confirm permanent closure'},
      {name:'Support team',value:'`/ticket queue` · See tickets you can access\n`/ticket claim` / `/ticket release` · Take or release an assignment\n`/ticket priority` / `/ticket transfer` · Triage or hand off\n`/ticket add` / `/ticket remove` · Manage guests\n`/ticket resolve` · Ask the opener to accept closure\n`/ticket export` · Save a snapshot to private logs'},
      {name:'Administrators',value:'`/ticket setup` · Post or replace a panel\n`/ticket panels` · List configured panels\n`/ticket check` · Check the default panel or choose a named panel\n`/ticket dashboard` · Pair if the host has enabled it'},
      {name:'Privacy',value:'Only the opener, staff, invited guests and server admins can see the ticket. New guests can see earlier messages. Never post passwords, tokens or payment details.'},
    ).setFooter({text:'Cerberus Tickets · Quick guide'});
  return i.editReply({embeds:[guide],components:[new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel('Cerberus Tickets website').setStyle(ButtonStyle.Link).setURL(website)
  )],...opts});
}
// The top-level alias and original subcommand share a single private path.
async function routeHelp(i) {
  if (!i.isChatInputCommand() || !i.inCachedGuild()) return false;
  if (i.commandName!=='help' && (i.commandName!=='ticket' || i.options.getSubcommand()!=='help')) return false;
  await i.deferReply(privateReply);
  await showHelp(i);
  return true;
}
async function registerCommands(c,guildId) {
  c.user.setActivity({name:'/help | '+new URL(website).hostname,type:ActivityType.Watching});
  if(guildId) await (await c.guilds.fetch(guildId)).commands.set([cmd,helpCmd]);
  else await c.application.commands.set([cmd,helpCmd]);
}
// The FAQ uses no ticket or member data and does not change the server.
async function showFaq(i,origin,lookup=lookupFaq) {
  if (!origin) return i.editReply(fail('The public FAQ is not enabled on this bot. Run /ticket help for the command guide.'));
  const topic=i.options.getString('topic',true);
  if (!Object.hasOwn(FAQ_TOPICS,topic)) return i.editReply(fail('Choose one of the listed public FAQ topics.'));
  let result;
  try { result=await lookup(topic,origin); } catch { result=null; }
  if (!result) return i.editReply(fail('The public FAQ is temporarily unavailable. Run /ticket help or contact your support team.'));
  const embed=new EmbedBuilder().setColor(theme.faq).setTitle(FAQ_TOPICS[topic].label)
    .setDescription(result.answer).setFooter({text:'Veyra Public Support · Public FAQ only'});
  if (result.sources.length) embed.addFields({name:'Sources',value:result.sources.map((url,i)=>'[Source '+(i+1)+']('+url+')').join(' · ')});
  return i.editReply({embeds:[embed],...opts});
}
// Return true only for the registered FAQ command. The deferred reply is
// ephemeral and the lookup never enters the ticket mutation queue.
async function routeFaq(i,origin,lookup=lookupFaq) {
  if (!i.isChatInputCommand() || i.commandName!=='ticket' || i.options.getSubcommand()!=='faq') return false;
  await i.deferReply(privateReply);
  await showFaq(i,origin,lookup);
  return true;
}
async function checkReadable(request) {
  try {return await request();}
  catch(e) {
    if ([10003,10008,10011,50001,50013].includes(e.code))return null;
    throw e;
  }
}
async function showCheck(i,store) {
  if(!isAdmin(i))return failure('Only server administrators can check panel setup.');
  const slug=i.options.getString('panel')??'default';
  if(!validSlug(slug))return failure('Use a lowercase panel name. Run /ticket panels to see the available names.');
  const conf=panelEntries(store.data.guilds[i.guildId]).find(([name])=>name===slug)?.[1];
  if(!conf)return i.editReply(fail('No panel named **'+slug+'** is configured. Run /ticket panels or /ticket setup.'));
  const guild=i.guild,bot=guild.members.me;
  const fetch=id=>id?checkReadable(()=>fetchChannel(guild,id)):null;
  const [staff,channel,category,log]=await Promise.all([
    checkReadable(()=>guild.roles.fetch(conf.staff,{force:true,cache:false})),
    fetch(conf.channel),fetch(conf.category),fetch(conf.log),
  ]);
  const botHas=(target,flags)=>!!bot&&!!target.permissionsFor(bot)?.has(flags);
  const guildPermissions=bot?.permissions;
  const missing=Object.entries({
    ViewChannel:P.ViewChannel,SendMessages:P.SendMessages,ReadMessageHistory:P.ReadMessageHistory,
    EmbedLinks:P.EmbedLinks,AttachFiles:P.AttachFiles,ManageChannels:P.ManageChannels,ManageRoles:P.ManageRoles,
  }).filter(([,flag])=>!guildPermissions?.has(flag)).map(([name])=>name);
  const lines=[
    missing.length?'⚠️ Bot is missing server permissions: '+missing.join(', ')+'.':'✅ Bot has the required server permissions.',
    staff&&staff.id!==guild.id&&!staff.managed?'✅ Support role exists.':'⚠️ Support role is missing, inaccessible or invalid.',
  ];
  if(!conf.channel)lines.push('ℹ️ Legacy panel has no saved channel. Repost it with /ticket setup to check it.');
  else if(channel?.type!==ChannelType.GuildText)lines.push('⚠️ Panel channel is missing, inaccessible or not a text channel.');
  else if(!botHas(channel,[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.EmbedLinks])) lines.push('⚠️ Bot cannot view, post embeds or read history in the panel channel.');
  else {
    const post=await checkReadable(()=>channel.messages.fetch({message:conf.panel,force:true,cache:false}));
    const active=post?.author?.id===bot.id&&post.components?.some(row=>row.components?.some(component=>component.customId==='ct:open'));
    lines.push(active?'✅ Support panel message exists.':'⚠️ Support panel message is missing, inaccessible or no longer has its ticket menu.');
  }
  lines.push(!conf.category?'ℹ️ No separate ticket category is configured (optional).':
    category?.type!==ChannelType.GuildCategory?'⚠️ Ticket category is missing, inaccessible or invalid.':
    botHas(category,[P.ViewChannel,P.ManageChannels])?'✅ Bot can manage the configured ticket category.':'⚠️ Bot cannot view or manage the ticket category.');
  lines.push(!conf.log?'ℹ️ No private logs are configured. A confirmed close will not archive a transcript.':
    log?.type!==ChannelType.GuildText?'⚠️ Logs channel is missing, inaccessible or invalid.':
    bot&&log.id!==conf.channel&&safeLog(log,guild,conf.staff,bot)?'✅ Logs pass the bot’s privacy and attachment checks.':'⚠️ Logs fail privacy or bot-permission checks. Check @everyone visibility and staff/bot overrides.');
  return i.editReply(fail('**Panel check: '+slug+'**\n'+lines.join('\n')+'\n\nNo settings changed. Run /ticket setup to update a panel.'));
}
async function showOpen(i,store) {
  const match=panelByMessage(store.data.guilds[i.guildId],i.message.id);
  if (!match) return i.reply({...privateReply,content:'This panel was replaced. Please use the latest support panel.'});
  const [,conf]=match;
  const kind=i.values[0];
  if (!Object.hasOwn(types,kind)) return i.reply({...privateReply,content:'Unknown topic.'});
  return i.showModal(new ModalBuilder().setCustomId('ct:new:'+kind+':'+conf.panel).setTitle(types[kind])
    .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('summary')
      .setLabel('How can we help?').setStyle(TextInputStyle.Paragraph).setMinLength(5).setMaxLength(800).setRequired(true))));
}
async function open(i,store,kind,panelId,cooldowns) {
  const guildConf=store.data.guilds[i.guildId];
  const match=panelByMessage(guildConf,panelId);
  if (!match || !Object.hasOwn(types,kind)) return failure('That panel is no longer active.');
  const [slug,conf]=match;
  const owner=i.user.id;
  const k=i.guildId+':'+owner;
  const old=Object.values(store.data.tickets).find(t=>t.guild===i.guildId && t.owner===owner);
  if (old) {
    if (await fetchChannel(i.guild,old.channel)) return failure('You already have a ticket: <#'+old.channel+'>.');
    store.change(d=>{delete d.tickets[old.channel];});
  }
  if ((cooldowns.get(k)||0)>Date.now()) return failure('Please wait before opening another ticket.');
  if (!await i.guild.roles.fetch(conf.staff)) return failure('The support role was removed. Ask an administrator to run /ticket setup.');
  const parent = conf.category ? await fetchChannel(i.guild,conf.category) : null;
  if (conf.category && parent?.type !== ChannelType.GuildCategory) return failure('The configured ticket category was removed. Ask an administrator to run /ticket setup.');
  const number=guildConf.next;
  const ticket={number,owner,kind,panel:slug,staff:conf.staff,log:conf.log,priority:'normal',claim:null,guests:[],guild:i.guildId,createdAt:Date.now()};
  const channel=await i.guild.channels.create({
    name:'ticket-'+String(number).padStart(4,'0'),
    type:ChannelType.GuildText,topic:tag(ticket),parent:parent?.id,
    permissionOverwrites:[
      {id:i.guild.id,type:OverwriteType.Role,deny:[P.ViewChannel]},
      {id:owner,type:OverwriteType.Member,allow:rolePerms},
      {id:conf.staff,type:OverwriteType.Role,allow:rolePerms},
      {id:i.client.user.id,type:OverwriteType.Member,allow:botPerms},
    ],
    reason:'Cerberus Tickets: opened by '+owner,
  });
  ticket.channel=channel.id;
  try {
    await channel.send({embeds:[new EmbedBuilder().setColor(theme.ticket).setTitle('🎟️ Ticket #'+number+' · '+types[kind])
      .setDescription('Opened by <@'+owner+'>\n\n'+i.fields.getTextInputValue('summary'))
      .setFooter({text:'Cerberus Tickets · Keep sensitive details out of your ticket'})],
      components:[controls],...opts});
    store.change(d=>{d.tickets[channel.id]=ticket;d.guilds[i.guildId].next++;});
  } catch(e) {
    await channel.delete('Cerberus Tickets: incomplete setup').catch(()=>{});
    throw e;
  }
  const until=Date.now()+30000;
  cooldowns.set(k,until);
  setTimeout(()=>{if(cooldowns.get(k)===until) cooldowns.delete(k);},30000).unref();
  await i.editReply(fail('Your ticket is open: '+channel.url));
}
async function fetchHistory(channel) {
  let before;
  const rows=[];
  for (let n=0;n<5;n++) {
    const page=await channel.messages.fetch({limit:100,before,cache:false});
    rows.push(...page.values());
    if (page.size<100) break;
    before=page.last().id;
  }
  const truncated = rows.length===500 && (await channel.messages.fetch({limit:1,before,cache:false})).size>0;
  rows.sort((a,b)=>a.createdTimestamp-b.createdTimestamp || (BigInt(a.id)<BigInt(b.id)?-1:1));
  return {rows,truncated};
}
async function finish(i,store,t,channel,resolutionReason) {
  let summary='Ticket closed; no transcript channel was configured.';
  if (t.log) {
    const log=await fetchChannel(i.guild,t.log);
    if (!safeLog(log,i.guild,t.staff,i.guild.members.me) || log.id===channel.id) return failure('The transcript channel is missing or no longer private. The ticket was not deleted.');
    {
      const {rows,truncated}=await fetchHistory(channel);
      const buffer=Buffer.from(transcriptText(t,rows,truncated,resolutionReason));
      if (buffer.length>7_500_000) return failure('The transcript is too large to archive safely. The ticket was not deleted.');
      // Check again after fetching history in case the log permissions changed.
      const target=await fetchChannel(i.guild,t.log);
      if (!safeLog(target,i.guild,t.staff,i.guild.members.me)) return failure('The log channel changed while preparing the transcript. Nothing was deleted.');
      await target.send({content:'Ticket #'+t.number+' · '+types[t.kind]+' · Closed by <@'+i.user.id+'>',files:[{attachment:buffer,name:'ticket-'+t.number+'.txt'}],...opts});
    }
    summary='Ticket closed and the transcript was saved in the staff logs.';
  }
  await channel.delete('Cerberus Tickets #'+t.number+' closed by '+i.user.id);
  store.change(d=>{delete d.tickets[channel.id];});
  await i.editReply(fail(summary)).catch(()=>{});
}
async function action(i,store,key,confirmations,nonce) {
  const t=store.data.tickets[i.channelId];
  if (!t || t.guild!==i.guildId) return failure('Use this action in a ticket channel.');
  const channel=await fetchChannel(i.guild,i.channelId);
  if (!channel || channel.topic!==tag(t)) return failure('The ticket channel no longer matches its saved record. Nothing was changed.');
  const staff=isStaff(i,t);
  const owner=i.user.id===t.owner;
  if (key==='status' && (owner||staff||t.guests.includes(i.user.id))) {
    return i.editReply(fail('Ticket #'+t.number+' · '+types[t.kind]+' · Priority: '+priorities[priorityOf(t)]+' · Owner <@'+t.owner+'> · '+(t.claim?'Claimed by <@'+t.claim+'>':'Unclaimed')+'.'));
  }
  if (key==='resolve-yes'||key==='resolve-no') {
    if (!owner) return failure('Only the original ticket opener can answer this resolution request.');
    const req=t.resolution;
    if (!req || req.id!==nonce || req.message!==i.message?.id || Date.now()>=req.expires)
      return failure('This resolution request has expired or was already answered.');
    if (key==='resolve-yes') {
      // Keep the persisted request intact if the private archive cannot be written.
      return finish(i,store,t,channel,req.reason);
    }
    store.change(d=>{delete d.tickets[channel.id].resolution;});
    await i.message.edit({content:'The ticket opener chose to keep this ticket open.',components:[],...opts}).catch(()=>{});
    return i.editReply(fail('Ticket kept open. You can continue the conversation here.'));
  }
  if (key==='close') {
    if (!staff && !owner) return failure('Only the ticket owner or staff can request closure.');
    // Bot restart intentionally invalidates unfinished confirmations.
    const n=require('node:crypto').randomUUID().slice(0,16);
    confirmations.set(n,{actor:i.user.id,channel:i.channelId,expires:Date.now()+120000});
    setTimeout(()=>confirmations.delete(n),120000).unref();
    const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ct:confirm:'+n)
      .setStyle(ButtonStyle.Danger).setLabel('Confirm close'));
    return i.editReply({content:'This permanently deletes this channel. '+(t.log?'A text transcript will be archived first.':'No transcript is configured.')+' Ignore this message to cancel. This button expires in two minutes.',components:[row],...opts});
  }
  if (key==='confirm') {
    const c=confirmations.get(nonce);
    if (!c||c.actor!==i.user.id||c.channel!==i.channelId||Date.now()>c.expires||(!owner&&!staff)) return failure('That confirmation is invalid or expired. Request closure again.');
    confirmations.delete(nonce);
    return finish(i,store,t,channel);
  }
  if (!staff) return failure('Only support staff can perform this action.');
  if (key==='export') return exportTranscript(i,store,t,channel,{fetchChannel,safeLog,fetchHistory,failure});
  if (key==='resolve') {
    if (t.resolution?.expires>Date.now()) return failure('A resolution request is already waiting for the ticket opener.');
    const reason=i.options.getString('reason',true).trim();
    if (!reason||reason.length>400) return failure('Enter a resolution reason between 1 and 400 characters.');
    const id=randomUUID(), expires=Date.now()+RESOLUTION_MS;
    const buttons=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ct:resolve-yes:'+id).setStyle(ButtonStyle.Danger).setLabel('Close ticket'),
      new ButtonBuilder().setCustomId('ct:resolve-no:'+id).setStyle(ButtonStyle.Secondary).setLabel('Keep open'));
    const message=await channel.send({
      content:'**Is this ticket resolved?** Only the ticket opener can answer. Closing permanently deletes this channel. '+
        (t.log?'A private text transcript will be saved first.':'No transcript is configured.')+
        '\n\n**Staff reason:** '+reason+'\n\nRequest expires <t:'+Math.floor(expires/1000)+':R>. No response leaves the ticket open.',
      components:[buttons],flags:MessageFlags.SuppressEmbeds,...opts,
    });
    try {
      store.change(d=>{d.tickets[channel.id].resolution={id,expires,reason,message:message.id};});
    } catch(e) {
      await message.delete().catch(()=>{});
      throw e;
    }
    return i.editReply(fail('Asked the ticket opener to confirm. No ticket was closed.'));
  }
  if (key==='claim') {
    if (t.claim) return failure('This ticket is already claimed by <@'+t.claim+'>.');
    store.change(d=>{d.tickets[channel.id].claim=i.user.id;});
    await channel.send(fail('🙋 Claimed by <@'+i.user.id+'>.')).catch(()=>{});
    return i.editReply(fail('Ticket claimed.'));
  }
  if (key==='release') {
    if (!t.claim) return failure('This ticket is already unclaimed.');
    if (t.claim!==i.user.id && !isAdmin(i)) return failure('Only the claimant or an administrator can release this ticket.');
    store.change(d=>{d.tickets[channel.id].claim=null;});
    await channel.send(fail('This ticket is now unclaimed.')).catch(()=>{});
    return i.editReply(fail('Claim released.'));
  }
  if (key==='priority') {
    const level=i.options.getString('level',true);
    if (!Object.hasOwn(priorities,level)) return failure('Choose Low, Normal, High or Urgent.');
    if (level===priorityOf(t)) return i.editReply(fail('Priority is already '+priorities[level]+'.'));
    store.change(d=>{d.tickets[channel.id].priority=level;});
    await channel.send(fail('Ticket priority is now **'+priorities[level]+'**.')).catch(()=>{});
    return i.editReply(fail('Priority updated to '+priorities[level]+'.'));
  }
  if (key==='transfer') {
    if (!t.claim) return failure('This ticket has not been claimed. Ask a staff member to claim it first.');
    if (t.claim!==i.user.id && !isAdmin(i)) return failure('Only the current claimant or a server administrator can transfer this ticket.');
    const user=i.options.getUser('member',true);
    if (user.bot || user.system) return failure('Choose a human support staff member.');
    if (user.id===t.claim) return failure('That member already has the claim.');
    // Force a server-scoped member fetch and refresh roles before testing staff permissions.
    await i.guild.roles.fetch();
    const member=await i.guild.members.fetch({user:user.id,force:true,cache:false})
      .catch(e=>{if(e.code===10007)return null;throw e;});
    if (!member || member.user.bot || member.user.system ||
        (!member.permissions.has(P.Administrator) && !member.roles.cache.has(t.staff))) {
      return failure('Choose a human member with this ticket’s support role or Administrator access in this server.');
    }
    store.change(d=>{d.tickets[channel.id].claim=user.id;});
    await channel.send(fail('Ticket handed off to <@'+user.id+'>.')).catch(()=>{});
    return i.editReply(fail('Ticket handed off to <@'+user.id+'>. The opener has not changed.'));
  }
  if (key==='add'||key==='remove') {
    const u=i.options.getUser('member',true);
    if (u.bot||u.id===t.owner) return failure('The ticket opener and bots cannot be added or removed as guests.');
    if (key==='add') {
      if (t.guests.includes(u.id)) return failure('This member is already a guest.');
      if (t.guests.length>=10) return failure('A ticket can have no more than ten guests.');
      const member=await i.guild.members.fetch(u.id).catch(e=>{if(e.code===10007)return null;throw e;});
      if (!member) return failure('That person is not in this server.');
      if (channel.permissionsFor(member)?.has(P.ViewChannel)) return failure('That member already has access through their role or server permissions.');
      await channel.permissionOverwrites.edit(u.id,Object.fromEntries(['ViewChannel','SendMessages','ReadMessageHistory','AttachFiles'].map(p=>[p,true])),{type:OverwriteType.Member});
      try {store.change(d=>{d.tickets[channel.id].guests.push(u.id);});}
      catch(e) {await channel.permissionOverwrites.delete(u.id).catch(()=>{});throw e;}
    } else {
      if (!t.guests.includes(u.id)) return failure('That member is not an added guest.');
      // Delete only the explicit guest overwrite. A staff or admin role can still have access.
      await channel.permissionOverwrites.delete(u.id);
      store.change(d=>{d.tickets[channel.id].guests=d.tickets[channel.id].guests.filter(x=>x!==u.id);});
    }
    return i.editReply(fail((key==='add'?'Guest added.':'Guest access removed. Staff roles and administrators retain their usual access.')));
  }
  return failure('Unknown ticket action.');
}
function discordDashboardAdapter(client,store,queue,lockedGuild) {
  const authorize=async(guildId,userId)=>{
    if (!client.isReady() || (lockedGuild && guildId!==lockedGuild)) return null;
    try {
      const guild=await client.guilds.fetch(guildId);
      await guild.roles.fetch();
      const member=await guild.members.fetch({user:userId,force:true,cache:false});
      return member.permissions.has(P.Administrator)?guild:null;
    } catch(e) {
      if ([10004,10007,50001,50013].includes(e.code)) return null;
      throw e;
    }
  };
  return {
    authorize,
    async read(guild) {
      const [roles,channels]=await Promise.all([guild.roles.fetch(),guild.channels.fetch()]);
      const all=Object.values(store.data.tickets).filter(t=>t.guild===guild.id && channels.has(t.channel));
      const conf=store.data.guilds[guild.id];
      return {
        guild:{name:guild.name},
        settings:conf?.panel?{staff:conf.staff,channel:conf.channel||null,category:conf.category,log:conf.log}:null,
        counts:{open:all.length,claimed:all.filter(t=>t.claim).length},
        tickets:all.sort((a,b)=>b.createdAt-a.createdAt).slice(0,100).map(t=>({number:t.number,topic:types[t.kind]||'Support',openedAt:t.createdAt,claimed:!!t.claim})),
        roles:[...roles.values()].filter(r=>r.id!==guild.id&&!r.managed).map(r=>({id:r.id,name:r.name})),
        textChannels:[...channels.values()].filter(c=>c?.type===ChannelType.GuildText&&!store.data.tickets[c.id]).map(c=>({id:c.id,name:c.name})),
        categories:[...channels.values()].filter(c=>c?.type===ChannelType.GuildCategory).map(c=>({id:c.id,name:c.name})),
      };
    },
    async publish(_guild,binding,choice,assertSession) {
      return queue(binding.guildId,async()=>{
        assertSession();
        const guild=await authorize(binding.guildId,binding.userId);
        if(!guild)throw Object.assign(Error('You no longer have Administrator access.'),{status:403});
        const [staff,channel,category,log]=await Promise.all([
          guild.roles.fetch(choice.staff),fetchChannel(guild,choice.channel),
          choice.category?fetchChannel(guild,choice.category):null,
          choice.log?fetchChannel(guild,choice.log):null,
        ]);
        if ((choice.category&&!category)||(choice.log&&!log)||store.data.tickets[choice.channel]||store.data.tickets[choice.log]) return failure('Choose existing panel and log channels that are not active ticket channels.');
        // No await between this check and publishPanel's call to send().
        // Logout after send has started cannot cancel that Discord operation.
        assertSession();
        const msg=await publishPanel(guild,store,{staff,channel,category,log});
        return {ok:true,url:msg.url};
      });
    },
  };
}
function main() {
  const token=process.env.DISCORD_TOKEN?.trim(), guildId=process.env.DISCORD_GUILD_ID?.trim();
  if (!token) throw Error('Set DISCORD_TOKEN for the separate Cerberus Tickets application.');
  if (guildId&&!snowflake.test(guildId)) throw Error('DISCORD_GUILD_ID must be a Discord server ID.');
  const store=new Store(process.env.TICKET_STATE_FILE||path.resolve('data/tickets.json'));
  const queue=keyedQueue(), confirmations=new Map(), cooldowns=new Map();
  const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.MessageContent],...opts});
  const settings=dashboardConfig(process.env);
  let supportOrigin=null;
  try {supportOrigin=faqOrigin(process.env.VEYRA_SUPPORT_ORIGIN);}
  catch(e) {console.error('[Cerberus Tickets] Public FAQ disabled:',e.message);}
  const dashboard=settings?createDashboard(settings,discordDashboardAdapter(client,store,queue,guildId)):null;
  client.once(Events.ClientReady, async c=>{
    try {
      // This application is dedicated to this bot and owns these command sets.
      await registerCommands(c,guildId);
      if(dashboard){
        dashboard.server.on('error',e=>console.error('[Cerberus Tickets] Dashboard listener error:',e.code||e.name));
        dashboard.start();
      }
      console.log('[Cerberus Tickets] Ready as '+c.user.tag+' (v'+version+')'+'; /ticket and /help registered '+(guildId?'in the configured server.':'globally.'));
    } catch(e) {
      console.error('[Cerberus Tickets] Command registration failed:',e.code||e.name);
      process.exitCode=1;
      c.destroy();
    }
  });
  client.on(Events.InteractionCreate,async i=>{
    const command=i.isChatInputCommand()&&i.commandName==='ticket';
    const helpAlias=i.isChatInputCommand()&&i.commandName==='help';
    const component=(i.isStringSelectMenu()||i.isButton()||i.isModalSubmit())&&i.customId.startsWith('ct:');
    if (!acceptsGuild(i,guildId) || (!command&&!component&&!helpAlias)) return;
    try {
      if(i.isStringSelectMenu() && i.customId==='ct:open') return await showOpen(i,store);
      if((command||helpAlias)&&await routeHelp(i))return;
      if(command&&await routeFaq(i,supportOrigin))return;
      await i.deferReply(privateReply);
      if(command&&i.options.getSubcommand()==='check')return await showCheck(i,store);
      await queue(i.guildId,async()=>{
        const [,key,arg,panelId]=(component?i.customId.split(':'):[]);
        const routed=command?i.options.getSubcommand():key;
        if(command&&routed==='setup') return setup(i,store);
        if(command&&routed==='panels') return showPanels(i,store);
        if(command&&routed==='queue') return showQueue(i,store,{isAdmin,isStaff});
        if(command&&routed==='dashboard'){
          if(!isAdmin(i))return failure('Only a Discord server administrator can pair with the dashboard.');
          if(!dashboard?.server.listening)return failure('The dashboard is not enabled by the bot host.');
          const url=dashboard.pair({guildId:i.guildId,userId:i.user.id});
          return i.editReply({...fail('Open your [private dashboard pairing link]('+url+'). It expires in 3 minutes, works once, and grants administrative access to this Discord server. Do not share it.'),flags:MessageFlags.SuppressEmbeds});
        }
        if(i.isModalSubmit()&&routed==='new') return open(i,store,arg,panelId,cooldowns);
        return action(i,store,routed,confirmations,arg);
      });
    } catch(e) {
      if (!e.userFacing) console.error('[Cerberus Tickets] Interaction failed:',e.code||e.name);
      const response=fail(e.userFacing?e.message:'Could not complete that action. Verify the bot’s permissions and try again.');
      if(i.deferred||i.replied) await i.editReply(response).catch(()=>{});
      else await i.reply({...response,...privateReply}).catch(()=>{});
    }
  });
  client.on(Events.ChannelDelete,channel=> {
    void queue(channel.guildId,()=> {
      if(store.data.tickets[channel.id]) store.change(d=>{delete d.tickets[channel.id];});
    }).catch(e=>console.error('[Cerberus Tickets] Ticket cleanup failed:',e.code||e.name));
  });
  client.on(Events.Error,e=>console.error('[Cerberus Tickets] Discord client error:',e.code||e.name));
  for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>{dashboard?.stop();client.destroy();});
  return client.login(token);
}
if(require.main===module) Promise.resolve().then(main).catch(e=>{
  console.error('[Cerberus Tickets] Startup failed:',e.code||e.message);
  process.exitCode=1;
});
module.exports={acceptsGuild,cmd,helpCmd,registerCommands,routeHelp,panel,safeLog,isStaff,fetchHistory,setup,open,action,publishPanel,discordDashboardAdapter,priorities,priorityOf,showOpen,showPanels,showHelp,showCheck,showFaq,routeFaq};
