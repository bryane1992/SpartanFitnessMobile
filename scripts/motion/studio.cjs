// Orthographic analytic solids. Metres in world space, +X forward, +Z up.
const {sin,cos,sqrt,max,min,abs,PI}=Math;
const X=[1,0,0],Y=[0,1,0],Z=[0,0,1],O=[0,0,0];
const add=(a,b,c=O)=>[a[0]+b[0]+c[0],a[1]+b[1]+c[1],a[2]+b[2]+c[2]];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const times=([x,y,z],k)=>[x*k,y*k,z*k];
const unit=a=>times(a,1/(sqrt(dot(a,a))||1));
const mix=(a,b,t)=>add(times(a,1-t),times(b,t));
const side=(a,k)=>add(a,[0,k,0]);
const clamp=t=>min(1,max(0,t));
const W=840,H=720;
function scene(){
  const objects=[];
  function solid(type,p,r,color,z=Z,y=Y){
    z=unit(z);
    if(abs(dot(z,unit(y)))>.998)y=abs(z[0])<.9?X:Z;
    const x=unit(cross(y,z));
    objects.push({type,p,r,color,axis:[x,cross(z,x),z]});
  }
  const oval=(...args)=>solid(0,...args);
  const box=(p,r,c,z,y)=>solid(1,p,times(r,.5),c,z,y);
  function rod(a,b,r,c){
    const v=sub(b,a),d=sqrt(dot(v,v));
    if(d>.0001)solid(2,mix(a,b,.5),[r,r,d*.5],c,v);
  }
  const ball=(p,r,c)=>oval(p,[r,r,r],c);
  const beam=(a,b,r,c)=>box(mix(a,b,.5),[r,r,sqrt(dot(sub(b,a),sub(b,a)))],c,sub(b,a));
  return {objects,oval,box,rod,ball,beam};
}
function camera(frames,angle,elevation){
  const a=angle*PI/180,b=elevation*PI/180;
  const dir=[sin(a)*cos(b),-cos(a)*cos(b),sin(b)];
  const right=[cos(a),sin(a),0],down=cross(right,dir),view=[right,down,dir];
  const project=v=>view.map(row=>dot(row,v));
  let l=Infinity,r=-Infinity,t=Infinity,bottom=-Infinity;
  for(const {objects} of frames)for(const obj of objects){
    const [x,y]=project(obj.p);
    const size=v=>obj.axis.map((u,i)=>abs(dot(u,v)*obj.r[i]));
    const extent=v=>{
      const [i,j,k]=size(v);
      return obj.type===0?sqrt(i*i+j*j+k*k):obj.type===1?i+j+k:sqrt(i*i+j*j)+k;
    };
    const dx=extent(right),dy=extent(down);
    l=min(l,x-dx);r=max(r,x+dx);t=min(t,y-dy);bottom=max(bottom,y+dy);
  }
  const zoom=min(W/(r-l),H/(bottom-t))*.907;
  const screen=v=>add(times(project(v),zoom),[(W-(l+r)*zoom)/2,(H-(t+bottom)*zoom)/2,0]);
  if(!Number.isFinite(zoom))throw Error('Invalid pose');
  return {project,screen,zoom,b};
}
const buf=Buffer.alloc(W*H*3),depth=new Float32Array(W*H);
const bg=Buffer.alloc(buf.length);
for(let j=0;j<H;j++)for(let i=0;i<W;i++){
  const light=24+48*j/H+17*(1-((i/W-.52)**2+(j/H-.56)**2)*2);
  bg.set([light,light+15,light+34],(j*W+i)*3);
}
function draw({objects},{project,screen,zoom,b}){
  bg.copy(buf);depth.fill(-Infinity);
  // Soft contact shadow with a wider penumbra for elevated surfaces.
  for(const {p,r,axis} of objects){
    const size=axis.reduce((s,v,i)=>s+(r[i]*v[2])**2,0)**.5;
    const foot=max(0,p[2]-size);
    if(foot>.85)continue;
    const [x,y]=screen([p[0]+.09*foot,p[1],0]);
    const w=(min(.38,max(...r))+.11+foot*.48)*zoom,h=w*max(.31,sin(b));
    const factor=.19/(1+foot*6);
    for(let j=max(0,Math.floor(y-h));j<min(y+h,H);j++){
      const d=1-((j-y)/h)**2;
      for(let i=max(0,Math.floor(x-w));i<min(x+w,W);i++){
        let s=d-((i-x)/w)**2;if(s<=0)continue;
        const k=(j*W+i)*3,f=1-s*s*factor;
        for(let c=k;c<k+3;c++)buf[c]=Math.round(buf[c]*f);
      }
    }
  }
  for(const {p,r,axis,type,color} of objects){
    const [cx,cy,cz]=screen(p), [u,v,w]=axis.map(project);
    const rx=r[0]*zoom,ry=r[1]*zoom,rz=r[2]*zoom;
    const dx=abs(u[0]*rx)+abs(v[0]*ry)+abs(w[0]*rz)+1;
    const dy=abs(u[1]*rx)+abs(v[1]*ry)+abs(w[1]*rz)+1;
    const x0=max(0,Math.floor(cx-dx)),x1=min(W,cx+dx);
    const y0=max(0,Math.floor(cy-dy)),y1=min(H,cy+dy);
    const [ux,uy,uz]=times(u,1/rx),[vx,vy,vz]=times(v,1/ry),[wx,wy,wz]=times(w,1/rz);
    const A=uz*uz+vz*vz+(type===0?wz*wz:0);
    const red=color>>16,green=(color>>8)&255,blue=color&255;
    const iz=1/(uz||1e-12),jz=1/(vz||1e-12),kz=1/(wz||1e-12);
    for(let j=y0;j<y1;j++){
      const y=j-cy;
      for(let i=x0;i<x1;i++){
        const x=i-cx,k=j*W+i;
        const a=x*ux+y*uy,e=x*vx+y*vy,f=x*wx+y*wy;
        let z,nu=0,nv=0,nw=0;
        if(type===1){
          const U=-a*iz,V=-e*jz,Q=-f*kz;
          const tu=U+abs(iz),tv=V+abs(jz),tw=Q+abs(kz);
          z=min(tu,tv,tw);
          if(z<max(U-abs(iz),V-abs(jz),Q-abs(kz)))continue;
          if(z===tu)nu=uz>0?1:-1;else if(z===tv)nv=vz>0?1:-1;else nw=wz>0?1:-1;
        }else{
          const B=a*uz+e*vz+(type===0?f*wz:0),C=a*a+e*e+(type===0?f*f:0)-1;
          const D=B*B-A*C;
          if(D<0)continue;
          z=A<1e-16?Infinity:(sqrt(D)-B)/A;
          if(type===2){
            const cap=-f*kz+abs(kz);
            if(z<cap-2*abs(kz))continue;
            if(z>cap){
              z=cap;if((a+z*uz)**2+(e+z*vz)**2>1)continue;
              nw=wz>0?1:-1;
            }
          }
          if(!nw){nu=(a+z*uz)/rx;nv=(e+z*vz)/ry;if(type===0)nw=(f+z*wz)/rz;}
        }
        if(cz+z<=depth[k])continue;
        depth[k]=cz+z;
        const s=1/sqrt(nu*nu+nv*nv+nw*nw);
        const nx=(u[0]*nu+v[0]*nv+w[0]*nw)*s;
        const ny=(u[1]*nu+v[1]*nv+w[1]*nw)*s;
        const nz=(u[2]*nu+v[2]*nv+w[2]*nw)*s;
        const lum=.49+.52*max(0,-.47*nx-.72*ny+.51*nz)+.17*max(0,nx-ny*.35);
        const rim=42*max(0,.75*nx-.55*ny-.36*nz)**2+19*max(0,-nx-.4*nz)**2;
        const spec=26*max(0,-.27*nx-.41*ny+.87*nz)**24;
        buf[k*3]=min(255,red*lum+rim+spec);
        buf[k*3+1]=min(255,green*lum+rim*1.23+spec);
        buf[k*3+2]=min(255,blue*lum+rim*1.6+spec+5);
      }
    }
  }
  return buf;
}
module.exports={X,Y,Z,O,add,sub,dot,cross,times,unit,mix,side,clamp,W,H,scene,camera,draw};
