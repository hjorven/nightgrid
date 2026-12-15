// GLSL ES 3.0 shaders (03-design.md 3.3). Kept as strings so the build needs no loader.
export const VS_FULL = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0,1); }`;

export const FS_COMP = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uTone, uLight;
uniform vec2 uRes, uWorld;
uniform vec2 uCamPx;      // integer art-pixel offset of the view centre (world * zoom)
uniform float uZoom, uTermX, uBright, uLightScale;
const vec3 VOID=vec3(.024,.035,.078);
const vec3 INK0=vec3(19./255.,26./255.,51./255.);
const vec3 INKB=vec3(34./255.,44./255.,82./255.);
const vec3 G1=vec3(43./255.,23./255.,8./255.), G2=vec3(110./255.,63./255.,18./255.), G3=vec3(194./255.,122./255.,34./255.);
const vec3 G4=vec3(245./255.,176./255.,74./255.), G5=vec3(1.,230./255.,176./255.);
const vec3 PAPER=vec3(219./255.,224./255.,240./255.), INKD=vec3(20./255.,26./255.,51./255.), PAPER2=vec3(196./255.,203./255.,224./255.);
float bayer(vec2 p){ ivec2 q=ivec2(mod(p,4.)); int i=q.x+q.y*4;
  int m[16]=int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5); return (float(m[i])+.5)/16.; }
float hatch(vec2 p,int d,float t){ float c = d==0? p.y : d==1? (p.x+p.y)*.7071 : d==2? (p.x-p.y)*.7071 : p.x;
  float m = mod(c,4.); float dist=min(m,4.-m); return dist < t*2. ? 1. : 0.; }
void main(){
  vec2 px = floor(gl_FragCoord.xy);
  vec2 sp = vec2(px.x, uRes.y-1.-px.y);
  vec2 half_ = floor(uRes*.5);
  vec2 anchor = sp - half_ + uCamPx;            // world-anchored integer pattern coordinate
  vec2 w = (anchor + .5)/uZoom;                 // world units
  vec4 tv = texture(uTone, w/uWorld);
  float tone = tv.r; int dir = int(floor(tv.g*255./80.+.5));
  if (w.x<0.||w.y<0.||w.x>uWorld.x||w.y>uWorld.y) tone=0.;
  float ink = tone>.97 ? 1. : hatch(anchor,dir,min(tone,.62)/.62*.5);
  if (tone>.62 && tone<=.97) ink = max(ink, hatch(anchor,(dir+1)%4,(tone-.62)/.38*.6));
  float L = texture(uLight, vec2(gl_FragCoord.x/uRes.x, gl_FragCoord.y/uRes.y)).r * uLightScale;
  float b = bayer(anchor);
  vec3 night;
  vec3 inkDark = mix(INK0, INKB, uBright);
  if (ink>.5){ float x=clamp(L*1.25,0.,1.)*4.+b; int i=int(floor(x));
    night = i<=0?inkDark: i==1?G2: i==2?G3: i==3?G4: G5; }
  else { float x=clamp(L*.95,0.,1.)*4.+b-.25; int i=int(floor(x));
    night = i<=0?VOID: i==1?G1: i==2?G2: i==3?G3: G4; }
  float dt = max(0.,tone-.12)*.45;
  float dink = tone>.97 ? 1. : hatch(anchor,dir,dt);
  vec3 day = dink>.5 ? INKD : (tone>.3 && b<.25 ? PAPER2 : PAPER);
  // terminator: day west of uTermX, dithered over 90 art px
  float d = clamp((uTermX - w.x)*uZoom/90.+.5, 0., 1.);
  o = vec4(d > b ? day : night, 1.);
}`;

export const VS_LIGHT = `#version 300 es
in vec2 a; in vec4 inst;
uniform vec2 uRes, uCamPx; uniform float uZoom;
out vec2 q; out float I;
void main(){ q=a; I=inst.w;
  vec2 s = inst.xy*uZoom - uCamPx + floor(uRes*.5) + a*inst.z*uZoom;
  gl_Position=vec4((s/uRes*2.-1.)*vec2(1,-1),0,1); }`;

export const FS_LIGHT = `#version 300 es
precision highp float; in vec2 q; in float I; out vec4 o;
void main(){ float r=dot(q,q); if(r>1.) discard; float f=(1.-r); o=vec4(f*f*I,0,0,1); }`;

export const VS_SOLID = `#version 300 es
in vec2 a; in vec4 c;
uniform vec2 uRes, uCamPx; uniform float uZoom, uPt;
out vec4 vc;
void main(){ vc=c;
  vec2 s = floor(a*uZoom - uCamPx + floor(uRes*.5)) + .5;
  gl_Position=vec4((s/uRes*2.-1.)*vec2(1,-1),0,1); gl_PointSize=uPt; }`;

export const FS_SOLID = `#version 300 es
precision highp float; in vec4 vc; out vec4 o; void main(){ o=vc; }`;

/** screen-space solid (pixel coordinates), for markers drawn in art pixels */
export const VS_SCREEN = `#version 300 es
in vec2 a; in vec4 c; uniform vec2 uRes; uniform float uPt; out vec4 vc;
void main(){ vc=c; vec2 s=floor(a)+.5; gl_Position=vec4((s/uRes*2.-1.)*vec2(1,-1),0,1); gl_PointSize=uPt; }`;

export const FS_GLOBE = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uTone, uLights;
uniform vec2 uRes, uC; uniform float uRot, uSun, uR;
const vec3 VOID=vec3(.024,.035,.078), INK0=vec3(19./255.,26./255.,51./255.);
const vec3 G2=vec3(110./255.,63./255.,18./255.), G3=vec3(194./255.,122./255.,34./255.), G4=vec3(245./255.,176./255.,74./255.), G5=vec3(1.,230./255.,176./255.);
const vec3 PAPER=vec3(219./255.,224./255.,240./255.), INKD=vec3(20./255.,26./255.,51./255.), WIRE=vec3(111./255.,134./255.,1.);
float bayer(vec2 p){ ivec2 q=ivec2(mod(p,4.)); int i=q.x+q.y*4;
  int m[16]=int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5); return (float(m[i])+.5)/16.; }
void main(){
  vec2 px=floor(gl_FragCoord.xy); vec2 c=floor(uC);
  vec2 p=(px-c)/uR; float r2=dot(p,p);
  float b=bayer(px);
  if(r2>1.){ float st=fract(sin(dot(px,vec2(12.9898,78.233)))*43758.5453); o=vec4(st>.9985?vec3(.5,.55,.7):VOID,1); return; }
  float z=sqrt(1.-r2);
  float lat=asin(p.y); float lon=atan(p.x,z)+uRot;
  vec2 uv=vec2(fract(lon/6.2831853+.5), .5-lat/3.14159265);
  vec4 tv=texture(uTone,uv); float land=tv.r; float link=tv.g;
  float L=texture(uLights,uv).r;
  // sun direction in the globe's own longitude
  float sunLon=uSun; float day=cos(lon-sunLon)*cos(lat);
  float shade=clamp(day*4.+.5,0.,1.);
  float ink = land>.5 ? (mod(px.y,4.)<1. ? 1. : 0.) : (mod(px.x+px.y,4.)<1. && land>.2 ? 1. : 0.);
  vec3 night = ink>.5 ? INK0*1.4 : VOID;
  if (L>0.){ float x=clamp(L,0.,1.)*4.+b; int i=int(floor(x)); if(i>=1) night = i==1?G2: i==2?G3: i==3?G4: G5; }
  if (link>.5 && mod(px.x+px.y,2.)<1.) night = WIRE;
  vec3 dayc = land>.5 ? (ink>.5?INKD:PAPER) : (land>.2 && mod(px.x,3.)<1. && mod(px.y,3.)<1. ? INKD*1.5+.35 : PAPER*.9);
  if (link>.5) dayc = vec3(31./255.,51./255.,153./255.);
  float edge = r2>.97 ? 1. : 0.;
  vec3 col = shade > b ? dayc : night;
  if (edge>.5) col = mix(col, WIRE, .6);
  o=vec4(col,1);
}`;
