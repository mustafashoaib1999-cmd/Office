"""Urdu voice-over: your recordings from voice/rec/01.m4a … 11.m4a, or espeak-ng for any line not recorded. Each scene is stretched to fit its line (no unnatural speed-up),
the video is re-rendered with that timing, and the voice is mixed in.
Usage (from marketing/ad): python3 voice/make-voice.py   -> qalam-office-ad-voice.mp4"""
import subprocess, json, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
# (scene start, scene end in the original design timeline, line)
LINES = [
 (0.0, 3.6, 'رُکیں! کیا آپ بھی کریک مائیکروسافٹ آفس استعمال کرتے ہیں؟'),
 (3.6, 7.0, 'اس کے تین خطرے، جو زیادہ تر لوگ نہیں جانتے۔'),
 (7.0, 11.6, 'پہلا خطرہ: کریک فائل کے ساتھ وائرس بھی آ سکتا ہے۔'),
 (11.6, 16.2, 'دوسرا خطرہ: آپ کے پاس ورڈ اور بینک کی معلومات چوری ہو سکتی ہیں۔'),
 (16.2, 20.8, 'تیسرا خطرہ: کریک سافٹ ویئر کو سیکیورٹی اپ ڈیٹ نہیں ملتی۔'),
 (20.8, 25.8, 'تو ابھی فُل اسکین چلائیں، پاس ورڈ بدلیں، اور اصلی سافٹ ویئر استعمال کریں۔'),
 (25.8, 30.0, 'پیش ہے قلم آفس۔ پاکستان میں بنایا گیا۔'),
 (30.0, 35.0, 'ڈاکس، شیٹس اور پی ڈی ایف۔ آفس کا ہر کام، ایک ہی جگہ۔'),
 (35.0, 45.0, 'مائیکروسافٹ آفس کی ہر سال فیس، قلم آفس صرف ایک بار۔ کوئی اکاؤنٹ نہیں، لینکس پر بھی چلتا ہے، اور آپ کا ڈیٹا صرف آپ کے پاس۔'),
 (45.0, 51.0, 'یہ ویڈیو اپنے گروپس اور دوستوں کو ضرور بھیجیں۔'),
 (51.0, 56.0, 'قلم آفس۔ پاکستان کا اپنا آفس۔'),
]
LEAD, TAIL = 0.35, 0.55   # silence before/after each line inside its scene
def dur(f):
    return float(json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','json',f]))['format']['duration'])
warp, real, inputs, filters = [[0.0, 0.0]], 0.0, [], []
for i, (a, b, text) in enumerate(LINES):
    raw = f'l{i:02d}.wav'
    rec = next((f'rec/{i+1:02d}.{e}' for e in ('m4a','mp3','wav','ogg','aac','opus','mp4','webm') if os.path.exists(f'rec/{i+1:02d}.{e}')), None)
    if rec:   # your own recording: cut silence at both ends, reduce hiss
        subprocess.run(['ffmpeg','-loglevel','error','-y','-i',rec,'-af',
            'afftdn=nf=-25,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,'
            'areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.1,areverse,'
            'aresample=44100','-ac','1',raw], check=True)
    else:     # computer voice
        subprocess.run(['espeak-ng','-v','ur','-s','168','-p','38','-g','2','-w',raw,text], check=True)
    d = dur(raw)
    length = max(b - a, LEAD + d + TAIL)
    filters.append(f'[{i}:a]adelay={int((real+LEAD)*1000)}|{int((real+LEAD)*1000)},aformat=channel_layouts=stereo:sample_rates=44100[a{i}]')
    inputs += ['-i', raw]
    real += length
    warp.append([round(real, 3), b])
    print(f'scene {i+1}: line {d:.2f}s, scene {b-a:.1f}s -> {length:.2f}s')
json.dump(warp, open('timeline.json', 'w'))
mix = ''.join(f'[a{i}]' for i in range(len(LINES)))
fc = ';'.join(filters) + f';{mix}amix=inputs={len(LINES)}:normalize=0,highpass=f=90,lowpass=f=9000,acompressor=threshold=-20dB:ratio=3,loudnorm=I=-16:TP=-1.5,apad[v]'
subprocess.run(['ffmpeg','-loglevel','error','-y',*inputs,'-filter_complex',fc,'-map','[v]','-t',str(real),'voice.wav'], check=True)
subprocess.run(['node','../render.mjs','silent.mp4','--warp','timeline.json'], check=True)
subprocess.run(['ffmpeg','-loglevel','error','-y','-i','silent.mp4','-i','voice.wav','-map','0:v','-map','1:a','-c:v','copy','-c:a','aac','-b:a','160k','-shortest','-movflags','+faststart','../qalam-office-ad-voice.mp4'], check=True)
for f in os.listdir('.'):
    if f.endswith('.wav') or f == 'silent.mp4': os.remove(f)
print(f'wrote ../qalam-office-ad-voice.mp4 ({real:.1f}s)')
