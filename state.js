'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

class Store {
  constructor(file) {
    this.file = file;
    this.data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8'))
      : { version:1, guilds:{}, tickets:{} };
    if (this.data.version !== 1 || !this.data.guilds || !this.data.tickets) {
      throw Error('Unsupported or unreadable ticket state (not reset)');
    }
  }
  change(edit) {
    const draft = structuredClone(this.data);
    edit(draft);
    fs.mkdirSync(path.dirname(this.file), {recursive:true,mode:0o700});
    const tmp = this.file + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(draft, null, 2), {flag:'wx',mode:0o600});
      fs.renameSync(tmp, this.file);
    } finally {
      fs.rmSync(tmp, {force:true});
    }
    this.data = draft;
  }
}

function keyedQueue() {
  const pending = new Map();
  return (key, job) => {
    const run = (pending.get(key) || Promise.resolve()).catch(()=>{}).then(job);
    pending.set(key, run);
    return run.finally(()=>{ if (pending.get(key) === run) pending.delete(key); });
  };
}

function transcriptText(ticket, rows, truncated = false, resolutionReason) {
  const header = [
    'Cerberus Tickets transcript: #' + ticket.number,
    'Opened at ' + new Date(ticket.createdAt).toISOString(),
    'Opened by Discord user ' + ticket.owner,
    'Topic: ' + (ticket.topicLabel||ticket.kind),
    ...(resolutionReason ? ['Resolution reason: ' + resolutionReason.split(/\r?\n/).map(line=>line.trim()).join(' ')] : []),
    truncated ? 'Only the newest 500 messages are included.' : 'All retrievable messages are included.',
    'Message content and links are controlled by participants. Do not follow untrusted links.',
    '',
  ].join('\n');
  return header + rows.map(m=>[
    '\n[' + new Date(m.createdTimestamp).toISOString() + '] ' + m.author.tag + ' (' + m.author.id + ')',
    m.content || '[no text]',
    ...[...m.attachments.values()].map(a=>'[Attachment] ' + a.name + ': ' + a.url),
    ...m.embeds.map(e=>e.title ? '[Embed] ' + e.title : '[Embed]'),
  ].join('\n')).join('\n');
}

const snowflake = /^\d{17,20}$/;
module.exports = { Store, keyedQueue, transcriptText, snowflake };
