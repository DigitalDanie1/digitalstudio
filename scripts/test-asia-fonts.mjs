import assert from 'node:assert/strict';
import { styleOf, captionFontDir, buildAss, AI_STYLES, CAP_FONTS, CAP_STYLES } from '../runner/ai.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caption-test-'));
try {
  for (const key of ['anton','bebas','bangers','blackops','impact','helvetica','arialblack']) {
    const family = CAP_FONTS[key].family;
    const styles = new Set();
    for (const capStyle of Object.keys(CAP_STYLES)) {
      const ass = buildAss({ frame: { l1: 'FINALS', l2: 'Watch the grip' }, fx: [],
        captions: [[0,1,'One shot'],[1,2,'Two points'],[2,3,'Win','',{ look:'punch' }]],
        capStyle, capFont:key }, { duration:3, cuts:[] }, AI_STYLES['yt-asia']);
      for (const name of ['TBox','TBoxG','TCtx','Cap','LkPunch']) assert(ass.includes('Style: '+name+','+family+','));
      const word = buildAss({ frame:{l1:'FINALS',l2:'GRIP'}, fx:[], captions:[[0,1,'One shot']], capFont:key, capStyle },
        {duration:3,cuts:[]}, styleOf({s:{channel:'yt-asia',look:'yt-wordpop-c'}}));
      assert(word.includes('Style: Word,'+family+','));
      if (capStyle !== 'mat') assert.equal(word.match(/^Style: Word,(.*)$/m)[1], word.match(/^Style: Cap,(.*)$/m)[1]);
      styles.add(ass.match(/^Style: TBox,.*$/m)[0]);
      if (process.env.TEST_FFMPEG && capStyle === 'mat') {
        fs.writeFileSync(path.join(dir,'test.ass'),ass);
        const r = spawnSync('ffmpeg',['-f','lavfi','-i','color=s=540x960','-vf',`subtitles=test.ass:fontsdir=${captionFontDir({s:{channel:'yt-asia'}})}`,'-frames:v','1','-f','null','-'], {cwd:dir,encoding:'utf8'});
        assert.equal(r.status,0,r.stderr);
        const selected = r.stderr.split('\n').find(x=>x.includes('fontselect: ('+family));
        assert(selected?.split('->')[1].replace(/[^a-zA-Z]/g,'').includes(family.replaceAll(' ','')),selected);
      }
    }
    assert.equal(styles.size,4);
  }
} finally { fs.rmSync(dir,{recursive:true}); }
