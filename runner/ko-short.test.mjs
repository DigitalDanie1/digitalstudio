import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {CHECKS,scoreFix,buildAss,checkEdit,checkRows,hardRows,parseScan,styleOf,KIM_LOOKS,kimLookOf,koShort,shortBeat,shortBrief,enEpisode,kimTitles} from './ai.mjs';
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
// 마지막 점검: 고친 줄만 바뀌고 나머지·모양은 그대로, 빈 글은 그 줄을 뺌
{ const d=fs.mkdtempSync(path.join(os.tmpdir(),'fn-check-'));fs.mkdirSync(path.join(d,'편집'));
 const W=(f,j)=>fs.writeFileSync(path.join(d,'편집',f),JSON.stringify(j)),E={dir:d,s:{channel:'yt-wrestling',look:'yt-mat',format:'shorts'},p:(...a)=>path.join(d,...a)};
 W('AI컷.json',{duration:20,cuts:[]});W('AI스타일.json',{frame:{},fx:[]});W('AI완성.json',{frame:{},fx:[]});
 W('AI자막.json',{speech:[{s:1,e:3,ko:'말 그대로',en:''}],ai:[[4,6,'틀린 이름',''],[7,7.5,'이 줄은 너무 길어서 절대 다 못 읽어요','']],mine:[[9,11,'내 자막']]});
 assert.equal(checkRows(E).length,4);assert.deepEqual(hardRows(checkRows(E)).map(x=>x.i),[2]);
 const o=checkEdit(E,[{i:1,t:'고친 말'},{i:2,t:''}]);assert.deepEqual(o.map(r=>[r.kind,r.ko]),[['sp','말 그대로'],['ai','고친 말'],['my','내 자막']]);assert.deepEqual([o[1].s,o[1].e],[4,6]);
 fs.rmSync(d,{recursive:true,force:true}); }
assert.deepEqual(parseScan('black_start:0 black_end:0.52 black_duration:0.52\n  I:  -70.0 LUFS\n    I:         -14.2 LUFS'),{black:[[0,0.5]],lufs:-14.2});assert.equal(Object.keys(CHECKS).length,13);
// 평가표: 다섯 항목이 다 있어야 하고 0.5점 단위
{ const five=['fresh','chara','feel','story','next'].map(id=>({id,n:7.3,why:'근거'}));assert.deepEqual(scoreFix(five).map(x=>x.n),[7.5,7.5,7.5,7.5,7.5]);
 assert.equal(scoreFix(five.slice(1)),null);assert.equal(scoreFix([{...five[0],n:11},...five.slice(1)]),null);assert.equal(scoreFix([{...five[0],n:null},...five.slice(1)]),null); }
// 레슬링 화면에는 왼쪽 위 이름표를 그리지 않음 (api 151)
{ const plan={duration:10,cuts:[{a:0,b:10,out:[0,10]}],who:''},fin={frame:{l1:'가',l2:'나'},captions:[],mine:[],credits:[],fx:[[2,4,{type:'label',k:'이름표시험',s:'소속시험'}]]};
 for(const look of ['yt-mat','yt-mat-c','yt-replay','yt-noway']){const st=styleOf({s:{channel:'yt-wrestling',look}});const a=buildAss(fin,plan,st,{});assert(!a.includes('이름표시험')&&!a.includes('소속시험'),look);} }
console.log('Korean Shorts policy OK',Object.keys(ENGINE_NAMES));
