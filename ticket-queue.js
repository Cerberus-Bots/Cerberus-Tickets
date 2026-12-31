'use strict';

const { ChannelType, PermissionsBitField } = require('discord.js');
const {archived}=require('./advanced');
const {panelEntries}=require('./panels');
const priorities = Object.freeze({urgent:0, high:1, normal:2, low:3});
const normalize = value => Object.hasOwn(priorities,value) ? value : 'normal';
const title = value => value[0].toUpperCase() + value.slice(1);
const id = /^\d{17,20}$/;
const flag = PermissionsBitField.Flags.ViewChannel;

function summarize(tickets, guildId, canView) {
  const rows = Object.values(tickets)
    .filter(t => t && t.guild === guildId && !archived(t) && id.test(t.channel) && canView(t.channel))
    .map(t => ({channel:t.channel, priority:normalize(t.priority), claimed:Boolean(t.claim),
      opened:Number.isSafeInteger(t.createdAt) && t.createdAt>=0 && t.createdAt<=8_640_000_000_000_000 ? t.createdAt : null}))
    .sort((a,b) => priorities[a.priority]-priorities[b.priority]
      || (a.opened ?? Infinity)-(b.opened ?? Infinity)
      || a.channel.localeCompare(b.channel));
  return {open:rows.length,urgent:rows.filter(t=>t.priority==='urgent').length,
    unclaimed:rows.filter(t=>!t.claimed).length,rows:rows.slice(0,10)};
}

async function showQueue(i,store,{isAdmin,isStaff}) {
  const conf=store.data.guilds[i.guildId];
  const respond=content=>i.editReply({content,allowedMentions:{parse:[]}});
  if(!isAdmin(i) && !panelEntries(conf).some(([,panel])=>isStaff(i,panel))) return respond('Only the server’s support staff and administrators can see the queue.');
  const channels=await i.guild.channels.fetch();
  const result=summarize(store.data.tickets,i.guildId,channelId=>{
    const channel=channels.get(channelId);
    return channel?.type===ChannelType.GuildText && channel.permissionsFor(i.member)?.has(flag)===true;
  });
  if(!result.open) return respond('No open tickets visible to you.');
  const lines=result.rows.map(row=>`• **${title(row.priority)}** · <#${row.channel}> · ${row.claimed?'Claimed':'Unclaimed'}${row.opened!==null?' · <t:'+Math.floor(row.opened/1000)+':R>':''}`);
  return respond([
    '**Support queue** (only tickets you can see)',
    `${result.open} open · ${result.unclaimed} unclaimed · ${result.urgent} urgent`,
    '', ...lines, ...(result.open>result.rows.length?['','Showing the first 10, highest priority first.']:[]),
  ].join('\n'));
}
module.exports={summarize,showQueue};
