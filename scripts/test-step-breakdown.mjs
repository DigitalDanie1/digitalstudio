import assert from 'node:assert/strict';
import {styleOf,stepSheet} from '../runner/ai.mjs';
for(const channel of ['yt-wrestling','yt-wrestling-kr','yt-asia']){
  const st=styleOf({s:{look:'yt-tech-focus',channel,band:true}});
  const en=channel==='yt-asia';
  const fx=[2,6,10,14].map(a=>[a,a+1,{type:'label',k:'one',s:'two',why:'why',key:en?'result':'지렛대'}]);
  fx.push([4,5,{type:'ring',x:.5,y:.5,t:'hips'}]);
  const ass=stepSheet({frame:{l1:'test',l2:'hook'},fx},{duration:20,cuts:[]},st,{w:1920,h:1080});
  assert(st.stepsMode && !st.band);
  for(const t of en?['STEP 4','SCIENCE','YOUR TURN']:['4단계','기술 원리','직접 해보기']) assert(ass.includes(t));
  assert(ass.includes('0:00:03.92,0:00:05.00,Mark'));
  assert(ass.includes('Highlight') && ass.includes('40D8FF'));
  if(!en){   // 한국어: key 가 영어 꼬리표면 기술 원리 칸 없음, 김대리 제목판이면 위 칸은 제목 두 줄만
    const junk=stepSheet({frame:{l1:'test',l2:'hook'},fx:fx.map(([a,b,f])=>[a,b,f.type==='label'?{...f,key:'result'}:f])},{duration:20,cuts:[]},st,{w:1920,h:1080});
    assert(!junk.includes('기술 원리') && !junk.includes('result'));
    const seen=[];
    stepSheet({frame:{l1:'test',l2:'hook'},fx},{duration:20,cuts:[]},st,{w:1920,h:1080},(a,b,l1,l2)=>seen.push([a,b,l1,l2]));
    assert.deepEqual(seen,[[0,20,'test','hook']]);
  }
}
