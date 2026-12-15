# Windows, Python 3.9+, FFmpeg with libx264 and drawtext. Render Blender frames first.
import subprocess, os, sys
from pathlib import Path
base=Path('assets/demos')
docs=Path('docs/demos')
base.mkdir(exist_ok=True)
docs.mkdir(exist_ok=True)
font=(Path(os.environ['WINDIR'])/'Fonts'/'arialbd.ttf').as_posix().replace(':',chr(92)+':')
def label(text,x,y,size,color='white',enable='1'):
    return f"drawtext=fontfile='{font}':text='{text}':fontsize={size}:fontcolor={color}:x={x}:y={y}:enable='{enable}'"
def encode(*args):
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-xerror','-y',*args],check=True)

# id, title, primary, supporting, timeline (source pose indices), poster, cue at frame
clips={
 'bench':('bench_press','Barbell bench press','Chest','Triceps + shoulders',
    [32]*5+list(range(32,-1,-1))+[0]*4+list(range(1,32)),22,
    [(0,'Plant both feet. Keep wrists over elbows.'),(25,'Lower to the chest with control.'),(42,'Press up and slightly back.')]),
 'swing':('kb_swings','Kettlebell swing','Glutes + hamstrings','Quads',
    list(range(25))+list(range(23,0,-1)),22,
    [(0,'Drive through the hips.'),(16,'Stand tall. Let the bell float.'),(31,'Hinge as the bell returns.')]),
 'wall':('wall_balls','Wall ball','Quads + glutes','Shoulders',
    list(range(32))+list(range(30,0,-1)),17,
    [(0,'Drive up from the squat.'),(17,'Extend and throw to the target.'),(36,'Catch at chest height and squat.')]),
 'burpee':('burpees','Burpee','Quads + glutes','Chest + arms',
    list(range(36))+list(range(34,13,-1))+list(range(57,88)),24,
    [(0,'Plant hands and hop back.'),(24,'Lower chest and thighs to the floor.'),(44,'Press up and bring feet forward.'),(62,'Jump and reach. Land softly.')]),
 'hip':('db_hip_thrust','Dumbbell hip thrust','Glutes','Hamstrings',
    [0]*6+list(range(33))+[32]*9+list(range(31,0,-1)),40,
    [(0,'Plant both feet and lift your hips.'),(29,'Line up shoulders, hips and knees.'),(49,'Lower slowly. Steady the dumbbell.')]),
}
for mode in sys.argv[1:] or clips:
    slug,title,main,secondary,poses,still,cues=clips[mode]
    folder=Path('.expo')/mode
    for pose in set(poses):
        frame=folder/('%03d.png'%pose)
        if not frame.is_file(): raise FileNotFoundError(frame)
    sequence=folder/'rep.txt'
    sequence.write_text(''.join("file '%03d.png'\nduration 0.04\n"%p for p in poses))
    filters=['setpts=N/(20*TB)','scale=840:-2','pad=840:720:0:(oh-ih)/2:color=0x283443' if mode!='hip' else 'pad=840:720:0:62:color=0x283443,fillborders=top=62:bottom=60:mode=smear',
        'pad=840:870:0:89:color=0x101722','setsar=1',
        label(title,24,11,34),label('GRITOS','w-tw-24',15,24,'0x9eb3cd'),
        'drawbox=x=25:y=58:w=17:h=17:color=0xff4834:t=fill',label(main,53,52,25),
        'drawbox=x=430:y=58:w=17:h=17:color=0xffa32b:t=fill',label(secondary,459,52,25),
        'drawbox=x=0:y=809:w=840:h=61:color=0x101722:t=fill']
    for j,(start,caption) in enumerate(cues):
        stop=cues[j+1][0] if j+1<len(cues) else len(poses)
        filters.append(label(caption,'(w-tw)/2',824,31,'white',f'between(n,{start},{stop-1})'))
    mp4=base/(slug+'.mp4')
    encode('-f','concat','-safe','0','-i',sequence,'-vf',','.join(filters),'-r','20','-frames:v',str(len(poses)),
           '-pix_fmt','yuv420p','-c:v','libx264','-crf','17','-movflags','+faststart',mp4)
    encode('-i',mp4,'-vf',f'select=eq(n\\,{still}),scale=560:580','-frames:v','1','-q:v','2',base/(slug+'.jpg'))
    encode('-i',mp4,'-filter_complex','fps=16,scale=560:580:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle','-loop','0',docs/(slug+'.gif'))
    print(slug,len(poses),mp4.stat().st_size)

if len(sys.argv)==1:
    # Join the review reel on the same time base as the originals.
    Path('.expo/clips.txt').write_text(''.join("file '../assets/demos/"+clip[0]+".mp4'\n" for clip in clips.values()))
    encode('-f','concat','-safe','0','-i',Path('.expo/clips.txt'),'-c','copy','-movflags','+faststart',docs/'gritos-preview.mp4')
