# Decode every frame of the review and mobile files, then check timings and motion.
from pathlib import Path
import subprocess
import json

def inspect(path,size,duration):
    report=json.loads(subprocess.check_output([
        'ffprobe','-v','error','-show_streams','-of','json',path]))
    video,=report['streams']
    assert (video['width'],video['height'])==size,path
    if path.suffix=='.mp4':
        assert video['codec_name']=='h264' and video['pix_fmt']=='yuv420p',path
    assert abs(float(video['duration'])-duration)<.09,path
    frames=subprocess.check_output(['ffmpeg','-v','error','-xerror','-i',path,
        '-vf','scale=128:132','-f','framemd5','-']).decode().splitlines()
    hashes={row.split(',')[-1] for row in frames if not row.startswith('#')}
    assert len(hashes)>14,path
    print('PASS',path,video['duration'],'seconds',len(hashes),'distinct frames')

lengths={'bench_press':73,'kb_swings':48,'wall_balls':62,'burpees':88,'db_hip_thrust':79}
for slug,frames in lengths.items():
    inspect(Path('assets/demos')/(slug+'.mp4'),(840,870),frames/20)
    inspect(Path('docs/demos')/(slug+'.gif'),(560,580),frames/20)
inspect(Path('docs/demos/gritos-preview.mp4'),(840,870),sum(lengths.values())/20)
