import test from 'node:test';
import assert from 'node:assert/strict';
import {connectionDevice,connectionDetailsMarkup,recordConnectionDevice} from '../public/js/connection-details.js';
import {aiProviderForGrant} from '../public/js/ai-launch.js';

test('connection devices describe the authorising browser and older dates stay honest',async()=>{
  for(const [userAgent,device] of [['Macintosh; Intel Mac OS X','Mac'],['Linux; Android 15','Android'],['iPhone; CPU iPhone OS 18','iPhone'],['iPad; CPU OS 18','iPad'],['Windows NT 10','Windows'],['Linux x86_64','Linux'],['','Device not recorded']])assert.equal(connectionDevice({userAgent}),device);
  assert.equal(connectionDevice({userAgent:'Macintosh',platform:'MacIntel',maxTouchPoints:5}),'iPad');
  const html=connectionDetailsMarkup('2026-11-11T18:35:00Z','Mac');
  assert(html.includes('<time datetime="2026-11-11T18:35:00.000Z">'));assert(html.includes('Mac'));assert.match(html,/\d{1,2}:\d{2}/);
  assert(connectionDetailsMarkup(null).includes('Device not recorded'));
  assert(!connectionDetailsMarkup('invalid','<img onerror=bad>').includes('<img'));
  assert.equal(aiProviderForGrant({client:{name:'Google'}})?.name,'Gemini');
  await assert.doesNotReject(recordConnectionDevice({rpc:async()=>{throw Error('Unavailable');}},{p_sharepenny:true}));
});
