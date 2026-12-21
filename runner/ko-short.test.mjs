import assert from 'node:assert/strict';
import {koShort,shortBeat,shortBrief,enEpisode,kimTitles} from './ai.mjs';
import {ENGINE_NAMES} from './engines.mjs';
for (const engine of Object.keys(ENGINE_NAMES)) {
 const s={engine,channel:'yt-wrestling',shortLang:'ko'};
 assert.match(shortBrief(s),/첫 1초/);
 for(const channel of ['yt-wrestling-kr','yt-politics','yt-christian']) assert(koShort({...s,channel}));
 for(const x of [{channel:'yt-asia'},{longform:true},{shortLang:'both'},{shortLang:'en'},{subsOpt:{techLang:'en',speechLang:'ko'}}])assert.equal(shortBrief({...s,...x}),'');
 assert(!koShort(enEpisode({s,p:x=>x}).s));
}
const ai=[[0,1,'왜 버틸까?'],[1.5,4,'팔을 넓게 짚어야 버텨']];
assert.equal(shortBeat({},12,ai).cta,4.08);
assert.equal(shortBeat({},5,ai).cta,null);
assert.equal(shortBeat({captions:[[0,1,'구독']]},12,ai).cta,null);
assert.equal(shortBeat({},30).cta,null);
const h=kimTitles(330);h.invite(4,false);assert.equal(h.sheet().match(/구독/g).length,1);
console.log('Korean Shorts policy OK',Object.keys(ENGINE_NAMES));
