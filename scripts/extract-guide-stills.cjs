// Extract two distinct positions from our own movement loops. No provider images.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'assets/positions');
fs.mkdirSync(out, {recursive:true});
const source = fs.readFileSync(path.join(root, 'src/data/offlineGuides.js'), 'utf8');
const ids = Array.from(source.matchAll(/^  (\w+): \{ (?:photos|frames): /gm), m=>m[1]);
if (!ids.length) throw Error('No movement IDs found');
for (const id of ids) {
  const input = path.join(root, 'assets/demos', id+'.mp4');
  const ffmpeg = args => execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-threads','1','-i',input,...args],{maxBuffer:8e6,windowsHide:true});
  const pixels = ffmpeg(['-vf','scale=60:62,format=gray','-f','rawvideo','pipe:1']);
  const area = 60*62;
  const count = pixels.length/area;
  if (!Number.isInteger(count)||count<3) throw Error('Bad loop: '+id);
  // Ignore the caption bands. Select the frame with the greatest change
  // from the opening position, excluding the transition back to the start.
  let best = 0, index = 0;
  for (let i=Math.ceil(count*0.15);i<count*0.88;i++) {
    let distance=0;
    for(let j=60*9;j<area-60*9;j++) distance+=Math.abs(pixels[i*area+j]-pixels[j]);
    if(distance>best){best=distance;index=i;}
  }
  if (!index) throw Error('No motion found: '+id);
  ffmpeg(['-vf','select=eq(n\\,0)+eq(n\\,'+index+')','-fps_mode','passthrough','-frames:v','2','-q:v','3','-start_number','0','-y',path.join(out,id+'-%d.jpg')]);
}
console.log('Extracted pairs from',ids.length,'local GritOS videos');
