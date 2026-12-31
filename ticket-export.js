'use strict';

const { PermissionsBitField } = require('discord.js');
const { transcriptText } = require('./state');
const {htmlTranscript}=require('./advanced');
const maxBytes = 7_500_000;
const cooldownMs = 60_000;

async function exportTranscript(i, store, ticket, channel, {fetchChannel, safeLog, fetchHistory, failure, now=Date.now,format='txt'}) {
  // The dispatcher has already verified ticket identity and staff status.
  if (channel.permissionsFor(i.member)?.has(PermissionsBitField.Flags.ViewChannel)!==true) return failure('You do not have access to this ticket.');
  if (!ticket.log || ticket.log===channel.id) return failure('Set up a separate private transcript channel for this panel before exporting.');
  if (ticket.lastExportedAt && now()-ticket.lastExportedAt<cooldownMs) return failure('This ticket was just exported. Wait one minute before exporting it again.');
  const allowed = log => safeLog(log,i.guild,ticket.staff,i.guild.members.me);
  if (!allowed(await fetchChannel(i.guild,ticket.log))) return failure('The transcript channel is missing or no longer private. Nothing was exported.');
  const {rows,truncated}=await fetchHistory(channel);
  const text=transcriptText(ticket,rows,truncated,ticket.archiveReason);
  const buffer=Buffer.from(format==='html'?htmlTranscript(text):text);
  if (buffer.length>maxBytes) return failure('This transcript is too large to export safely.');
  const target=await fetchChannel(i.guild,ticket.log);
  if (!allowed(target)) return failure('Log permissions changed before export. Nothing was exported.');
  store.change(d=>{d.tickets[channel.id].lastExportedAt=now();});
  await target.send({content:'Ticket #'+ticket.number+' · Transcript snapshot requested by <@'+i.user.id+'>',files:[{attachment:buffer,name:'ticket-'+ticket.number+'-snapshot.'+(format==='html'?'html':'txt')}],allowedMentions:{parse:[]}});
  return i.editReply({content:'A transcript snapshot was sent to the private staff logs. The ticket is still open.',allowedMentions:{parse:[]}});
}

module.exports={exportTranscript};
