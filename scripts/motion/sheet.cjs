const fs=require('node:fs'),{execFileSync}=require('node:child_process');
const ids=Object.keys(require('./routines.cjs'));
const start=Number(process.argv[2]||0),end=Number(process.argv[3]||start+36);
const set=ids.slice(start,end),dir='.expo/motion/';
fs.writeFileSync(dir+'sheet.txt',set.map(id=>"file '../../assets/demos/"+id+".jpg'").join('\n'));
execFileSync('ffmpeg',['-loglevel','error','-y','-f','concat','-safe','0','-i',dir+'sheet.txt','-vf','scale=196:203,tile=6x'+Math.ceil(set.length/6),'-frames:v','1',dir+'sheet.jpg']);
