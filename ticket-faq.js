'use strict';
const {createSupportClient,normalizeSupportOrigin:faqOrigin,SUPPORT_TOPICS}=require('@lowtidecoder/veyra-support');
const TICKET_TOPICS=['open-ticket','ticket-privacy','no-api-key','self-host','veyra-echo','bug-report'];
const FAQ_TOPICS=Object.freeze(Object.fromEntries(TICKET_TOPICS.map(id=>[id,SUPPORT_TOPICS[id]])));
async function lookupFaq(topic,origin,{fetchFn,timeoutMs}={}) {
  if(!origin||typeof topic!=='string'||!Object.hasOwn(FAQ_TOPICS,topic))return null;
  return createSupportClient({origin,fetch:fetchFn,timeoutMs}).lookup(topic);
}
module.exports={FAQ_TOPICS,faqOrigin,lookupFaq};
