import assert from 'node:assert/strict';
import {KIM_LOOKS,kimLookOf,koShort,shortBeat,shortBrief,enEpisode,kimTitles} from './ai.mjs';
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
const t=kimTitles(330);t.card(0,3,'인자강 중에서','[[가장]] 강한 남자들');const ts=t.sheet();
assert(ts.includes('인자강 중에서') && ts.includes('가장 강한 남자들') && !ts.includes('[['));
assert(+ts.match(/fs(\d+)[^}]*}가장 강한/)[1] > +ts.match(/fs(\d+)[^}]*}인자강/)[1]*1.4,'둘째 줄이 확실히 커야 함');
const long=kimTitles(330);long.card(0,3,'','누구 붙어도 이기나 진짜로 믿기 힘든 장면');assert(+long.sheet().match(/fs(\d+)[^}]*}누구/)[1]<50,'긴 제목은 칸 안에 맞게 줄어듦');
for(const id of Object.keys(KIM_LOOKS)){const x=kimTitles(330,id);x.card(0,5,'인자강 중에서','가장 강한 남자들');x.card(5,9,'앵클 픽','발목부터 잡는다','1단계');x.invite(2,false);const o=x.sheet();
 for(const w of ['인자강 중에서','가장 강한 남자들','앵클 픽','1단계','구독'])assert(o.includes(w),id+' '+w);assert(!/NaN|undefined|Infinity/.test(o),id);}
assert.equal(kimLookOf('없는것'),'tape');assert.equal(kimTitles(330,'x').sheet(),kimTitles(330).sheet());
console.log('Korean Shorts policy OK',Object.keys(ENGINE_NAMES));
