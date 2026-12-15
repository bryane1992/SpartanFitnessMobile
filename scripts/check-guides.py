# Decode every frame of the review and mobile files, then check timings and motion.
from pathlib import Path
import subprocess
import json
from concurrent.futures import ThreadPoolExecutor

def inspect(path,size,duration):
    report=json.loads(subprocess.check_output([
        'ffprobe','-v','error','-show_streams','-of','json',path]))
    video,=report['streams']
    assert (video['width'],video['height'])==size,path
    if path.suffix=='.mp4':
        assert video['codec_name']=='h264' and video['pix_fmt']=='yuv420p',path
    assert abs(float(video['duration'])-duration)<.09,path
    frames=subprocess.check_output(['ffmpeg','-v','error','-xerror','-i',path,
        '-vf','scale=180:186,crop=180:146:0:22','-pix_fmt','rgb24','-f','framemd5','-']).decode().splitlines()
    hashes={row.split(',')[-1] for row in frames if not row.startswith('#')}
    # Exclude captions from the frame comparison, including on isometric holds.
    assert len(hashes)>8,(path,len(hashes))
    print('PASS',path,video['duration'],'seconds',len(hashes),'distinct frames')

lengths={'bench_press':73,'kb_swings':48,'wall_balls':62,'burpees':88,'db_hip_thrust':79}
for slug,frames in lengths.items():
    inspect(Path('assets/demos')/(slug+'.mp4'),(840,870),frames/20)
    inspect(Path('docs/demos')/(slug+'.gif'),(560,580),frames/20)
inspect(Path('docs/demos/gritos-preview.mp4'),(840,870),sum(lengths.values())/20)

# Check the source timeline against both encodings.
specs=json.loads(subprocess.check_output(['node','-e',
    "console.log(JSON.stringify(Object.values(require('./scripts/motion/routines.cjs')).map(r=>[r.id,Math.round(r.duration*16)/16])))"]))

def check_pair(spec):
    slug,duration=spec
    inspect(Path('assets/demos')/(slug+'.mp4'),(840,870),duration)
    inspect(Path('docs/demos')/(slug+'.gif'),(420,435),duration)

with ThreadPoolExecutor(max_workers=4) as pool:
    list(pool.map(check_pair,specs))
print('PASS',len(lengths)+len(specs),'pairs and pilot reel')
