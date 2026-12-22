# 내 목소리 복제 일꾼 (mlx-audio · Qwen3-TTS Base). 실행기(voice.mjs)가 불러요:  python clone_tts.py <job.json>
# job = {model, ref_audio, ref_text, items: [{text, out, seed, ref_audio?, ref_text?}]}  — 모델은 한 번만 올려요. items 가 비면 모델 받기만.
# 줄에 ref_audio·ref_text 가 있으면 그 녹음(한국어·영어)으로, 없으면 job 의 것으로. 참조 녹음 분석은 mlx-audio 가 녹음마다 기억해요.
import json
import re
import sys
import wave


def write_wav(path, samples, rate):
    import numpy as np
    pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())


def main():
    with open(sys.argv[1], encoding='utf-8') as f:
        job = json.load(f)
    import mlx.core as mx
    import numpy as np
    from mlx_audio.tts.utils import load_model

    model = load_model(job['model'])
    rate = int(getattr(model, 'sample_rate', 24000) or 24000)
    items = job.get('items') or []
    for i, item in enumerate(items):
        text = item['text']
        mx.random.seed(int(item['seed']))
        ref_audio = item.get('ref_audio') or job['ref_audio']
        print(f'REF {i + 1} {ref_audio}', flush=True)
        results = model.generate(
            text=text,
            ref_audio=ref_audio,
            ref_text=item.get('ref_text') or job['ref_text'],
            lang_code='korean' if re.search('[가-힣]', text) else 'auto',
            max_tokens=min(2048, max(60, len(text) * 5)),  # 끝없이 말하지 않게 (약 12토큰 = 1초)
            verbose=False,
        )
        chunks = [np.array(r.audio, dtype=np.float32).reshape(-1) for r in results]
        if not chunks:
            raise RuntimeError('empty audio')
        write_wav(item['out'], np.concatenate(chunks), rate)
        print(f'PROGRESS {i + 1} {len(items)}', flush=True)
    print('DONE', flush=True)


if __name__ == '__main__':
    try:
        main()
    except Exception as e:  # 실행기가 한 줄만 읽어요
        print('ERROR ' + ' '.join(str(e).split())[:300], flush=True)
        sys.exit(1)
