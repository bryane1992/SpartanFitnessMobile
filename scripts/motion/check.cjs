const assert=require('node:assert/strict');
const routines=require('./routines.cjs');
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));

// Sanity checks on every exported pose. These catch broken IK and missing
// frames, but cannot determine whether a movement is suitable for an athlete.
function checkMotion(guides){
  let frames=0;
  for(const r of Object.values(routines)){
    const demo=guides[r.id];
    assert(demo,r.id);
    for(const key of ['targets','secondary','instructions'])assert.deepEqual(demo[key],r[key],r.id+' stale '+key);
    let last=null,moving=false;
    const n=Math.round(r.duration*16);
    for(let i=0;i<n;i++){
      const joints=[];
      const note=r.id+' frame '+i;
      r.frame(i/n,side=>{
        const {sh,elbow,hand,thigh,knee,foot,head}=side;
        for(const v of Object.values(side))assert(v.every(Number.isFinite),note);
        assert(distance(sh,elbow)<.37&&distance(elbow,hand)<.37,note+' arm length');
        assert(distance(thigh,knee)<.49&&distance(knee,foot)<.49,note+' leg length');
        assert(head[2]>.095&&hand[2]>.009&&elbow[2]>.005&&knee[2]>.035&&foot[2]>.04,note+' floor');
        joints.push(...Object.values(side));
      });
      if(last&&joints.some((v,j)=>distance(v,last[j])>.0001))moving=true;
      last=joints;
      frames++;
    }
    assert(moving,r.id+' static skeleton');
  }
  return frames;
}
module.exports=checkMotion;
