'use strict';
const MAX_NAMED_PANELS=12;
const slugPattern=/^[a-z0-9](?:[a-z0-9-]{0,22}[a-z0-9])?$/;
const validSlug=slug=>typeof slug==='string'&&slugPattern.test(slug);

function panelEntries(guild) {
  if(!guild)return [];
  const entries=guild.panel?[['default',guild]]:[];
  return entries.concat(Object.entries(guild.namedPanels||{}).filter(([slug,conf])=>slug!=='default'&&validSlug(slug)&&conf?.panel));
}
function panelByMessage(guild,id) {
  return panelEntries(guild).find(([,conf])=>conf.panel===id)??null;
}
function mayAddPanel(guild,slug) {
  const named=guild?.namedPanels||{};
  return slug==='default'||Object.hasOwn(named,slug)||Object.keys(named).length<MAX_NAMED_PANELS;
}
function savePanel(draft,guildId,slug,config) {
  const guild=draft.guilds[guildId]??={next:1};
  if (slug==='default') Object.assign(guild,config);
  else (guild.namedPanels??={})[slug]=config;
  guild.next??=1;
}
module.exports={MAX_NAMED_PANELS,validSlug,panelEntries,panelByMessage,mayAddPanel,savePanel};
