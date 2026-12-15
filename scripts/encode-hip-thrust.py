# Run after render-hip-thrust.py with pose indices 0 through 32.
import subprocess
from pathlib import Path
base=Path('assets/demos')
base.mkdir(exist_ok=True)
def encode(*args):
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y',*args], check=True)
def label(text,x,y,size,color='white',enable='1'):
    return f"drawtext=fontfile=arialbd.ttf:text='{text}':fontsize={size}:fontcolor={color}:x={x}:y={y}:enable='{enable}'"
filters=[
 'split[up][back];[up]tpad=start_mode=clone:start=7:stop_mode=clone:stop=10[a];[back]reverse,trim=start_frame=1:end_frame=32,setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1:a=0',
 'drawbox=x=0:y=0:w=900:h=108:color=0x101722@0.96:t=fill',
 'drawbox=x=32:y=24:w=6:h=60:color=0xff5638:t=fill',
 label('Dumbbell hip thrust',56,19,36),label('GRITOS   /   FORM GUIDE',57,66,18,'0xa6b9ce'),
 'drawbox=x=684:y=42:w=22:h=22:color=0xff492b:t=fill',
 label('GLUTES',720,39,28),
 'drawbox=x=0:y=591:w=900:h=49:color=0x101722:t=fill',
 label('Keep your feet planted and lift your hips.','(w-tw)/2',601,26,'white','lt(n,32)'),
 label('Finish in line from shoulders to knees.','(w-tw)/2',601,26,'white','between(n,32,52)'),
 label('Lower with control. Keep the weight steady.','(w-tw)/2',601,26,'white','gte(n,53)'),
 'format=yuv420p'
]
import os,shutil
font=(Path(os.environ['WINDIR'])/'Fonts'/'arialbd.ttf').as_posix().replace(':',chr(92)+':')
filters=[f.replace('fontfile=arialbd.ttf',"fontfile='"+font+"'") for f in filters]
os.chdir('.expo/hip')
encode('-framerate','20','-i','%03d.png','-filter_complex',','.join(filters),'-c:v','libx264','-crf','15','-movflags','+faststart','db-hip-thrust.mp4')
encode('-i','db-hip-thrust.mp4','-vf','select=eq(n\\,40),scale=648:-2','-frames:v','1','../../assets/demos/db-hip-thrust.jpg')
encode('-i','db-hip-thrust.mp4','-filter_complex','fps=16,scale=648:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle','-loop','0','../../assets/demos/db-hip-thrust.gif')
shutil.copyfile('db-hip-thrust.mp4','../../docs/db-hip-thrust.mp4')
