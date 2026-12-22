// Nachbearbeitung: weiche Schatten in Ecken (AO), Leuchten heller Stellen, kräftige warme Farben, sanfte Ränder.
// Alle Kacheln liegen in einem Bild; Ecken-Schatten und Rand rechnen aber je Kachel für sich.

import * as THREE from 'three';
import type { Rect } from './Stage';

const VERT = 'varying vec2 uv0;void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}';

const AO = `
uniform sampler2D depth; uniform vec2 px; uniform vec4 box; uniform vec2 nf; uniform vec2 tanf; varying vec2 uv0;
float lin(vec2 q){float z=texture2D(depth,q).r*2.-1.;return 2.*nf.x*nf.y/(nf.y+nf.x-z*(nf.y-nf.x));}
vec3 at(vec2 q){float d=lin(q);vec2 p=((q-box.xy)/box.zw*2.-1.)*tanf;return vec3(p*d,-d);}
void main(){
  vec2 uv=uv0; vec3 p=at(uv);
  if(-p.z>90.){gl_FragColor=vec4(1.);return;}
  vec3 a=at(uv+vec2(px.x,0.))-p,b=p-at(uv-vec2(px.x,0.)),c=at(uv+vec2(0.,px.y))-p,d=p-at(uv-vec2(0.,px.y));
  vec3 n=normalize(cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(d.z)?c:d));
  float r=clamp(.55/-p.z/tanf.y*.5*box.w,px.y*2.,.09*box.w);
  float rot=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2832;
  float occ=0.;
  for(int i=0;i<10;i++){
    float t=(float(i)+.5)/10.; float w=rot+float(i)*2.3999;
    vec2 q=uv+vec2(cos(w),sin(w))*r*sqrt(t)*vec2(px.x/px.y,1.);
    q=clamp(q,box.xy+px,box.xy+box.zw-px);
    vec3 v=at(q)-p; float l=dot(v,v);
    occ+=max(0.,dot(v,n)-.012*-p.z*.1-.01)/(l+.02)*smoothstep(1.6,.3,l);
  }
  float f=1.-clamp(occ*.17,0.,.75);
  gl_FragColor=vec4(mix(f,1.,smoothstep(45.,90.,-p.z)));
}`;

const BRIGHT = `uniform sampler2D map; uniform vec2 px; varying vec2 uv0;
vec3 g(vec2 o){vec3 c=min(texture2D(map,uv0+o*px).rgb,vec3(6.));float l=max(c.r,max(c.g,c.b));return c*smoothstep(1.0,1.9,l);}
void main(){gl_FragColor=vec4((g(vec2(-1.,-1.))+g(vec2(1.,-1.))+g(vec2(-1.,1.))+g(vec2(1.,1.)))*.25,1.);}`;

const BLUR = `uniform sampler2D map; uniform vec2 dir; varying vec2 uv0;
void main(){vec3 c=texture2D(map,uv0).rgb*.2270270;
c+=(texture2D(map,uv0+dir*1.3846).rgb+texture2D(map,uv0-dir*1.3846).rgb)*.3162162;
c+=(texture2D(map,uv0+dir*3.2308).rgb+texture2D(map,uv0-dir*3.2308).rgb)*.0702703;gl_FragColor=vec4(c,1.);}`;

const FINAL = `
uniform sampler2D map,ao,glow,glow2; uniform vec2 aopx; uniform vec4 box; uniform float useAo,vig,sat; varying vec2 uv0;
void main(){
  vec3 c=texture2D(map,uv0).rgb;
  if(useAo>.5){
    float f=0.; vec2 lo=box.xy+aopx,hi=box.xy+box.zw-aopx;
    for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)f+=texture2D(ao,clamp(uv0+vec2(x,y)*aopx*1.35,lo,hi)).r;
    f/=9.;
    // Ecken werden warm-violett statt grau.
    c*=mix(vec3(.42,.27,.36),vec3(1.),f);
  }
  c+=texture2D(glow,uv0).rgb*.30+texture2D(glow2,uv0).rgb*.34;
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=max(vec3(0.),mix(vec3(l),c,sat));
  // Schatten leicht kühl, Lichter leicht warm
  c*=mix(vec3(.965,.985,1.06),vec3(1.035,1.005,.95),smoothstep(.02,.75,l));
  vec2 v=(uv0-box.xy)/box.zw-.5;
  c*=1.-vig*smoothstep(.28,.95,dot(v,v)*2.1);
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Post {
  private readonly main: THREE.WebGLRenderTarget;
  private readonly ao: THREE.WebGLRenderTarget;
  private readonly glows: THREE.WebGLRenderTarget[];
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mats: Record<'ao' | 'bright' | 'blur' | 'final', THREE.ShaderMaterial>;
  private w = 1;
  private h = 1;
  /** Sparsam: ohne Ecken-Schatten. */
  lite = false;
  vignette = 0.32;
  saturation = 1.13;

  constructor(private readonly r: THREE.WebGLRenderer) {
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.main = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture });
    const small = { depthBuffer: false, type: THREE.HalfFloatType };
    this.ao = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.glows = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(1, 1, small));
    const make = (fragmentShader: string, uniforms: Record<string, unknown>, toneMapped = false) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])) });
    this.mats = {
      ao: make(AO, { depth: depthTexture, px: new THREE.Vector2(), box: new THREE.Vector4(), nf: new THREE.Vector2(), tanf: new THREE.Vector2() }),
      bright: make(BRIGHT, { map: this.main.texture, px: new THREE.Vector2() }),
      blur: make(BLUR, { map: null, dir: new THREE.Vector2() }),
      final: make(FINAL, { map: this.main.texture, ao: this.ao.texture, glow: this.glows[0].texture, glow2: this.glows[2].texture, aopx: new THREE.Vector2(), box: new THREE.Vector4(), useAo: 1, vig: 0.3, sat: 1.1 }, true),
    };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mats.final);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  resize(): void {
    const s = this.r.getDrawingBufferSize(new THREE.Vector2());
    this.w = s.x;
    this.h = s.y;
    const half = (n: number, k: number) => Math.max(1, Math.round(n / k));
    this.main.setSize(s.x, s.y);
    this.ao.setSize(half(s.x, 2), half(s.y, 2));
    this.glows.forEach((g, i) => g.setSize(half(s.x, i < 2 ? 4 : 10), half(s.y, i < 2 ? 4 : 10)));
  }

  /** Ab hier wird die Welt ins Zwischenbild gezeichnet. */
  begin(): THREE.WebGLRenderTarget {
    this.r.setRenderTarget(this.main);
    return this.main;
  }

  private pass(mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.r.setRenderTarget(to);
    this.r.render(this.scene, this.cam);
  }

  /** Rechtecke in Bildschirm-Pixeln (y nach unten), wie die Kacheln. */
  end(tiles: { rect: Rect; cam: THREE.PerspectiveCamera }[], W: number, H: number): void {
    const { r, mats } = this;
    const auto = r.autoClear;
    const shadows = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.autoClear = false;
    r.setScissorTest(false);
    const boxes = tiles.map(({ rect: q }) => new THREE.Vector4(q.x / W, (H - q.y - q.h) / H, q.w / W, q.h / H));
    if (!this.lite) {
      const u = mats.ao.uniforms;
      u.px.value.set(2 / this.w, 2 / this.h);
      tiles.forEach(({ cam }, i) => {
        const b = boxes[i];
        u.box.value.copy(b);
        u.nf.value.set(cam.near, cam.far);
        const t = Math.tan((cam.fov * Math.PI) / 360) / cam.zoom;
        u.tanf.value.set(t * cam.aspect, t);
        this.ao.scissor.set(b.x * this.ao.width, b.y * this.ao.height, b.z * this.ao.width, b.w * this.ao.height);
        this.ao.scissorTest = true;
        this.pass(mats.ao, this.ao);
      });
      this.ao.scissorTest = false;
    }
    mats.bright.uniforms.map.value = this.main.texture;
    mats.bright.uniforms.px.value.set(1 / this.w, 1 / this.h);
    this.pass(mats.bright, this.glows[0]);
    for (const [a, b] of [[0, 1], [2, 3]]) {
      const [A, B] = [this.glows[a], this.glows[b]];
      const u = mats.blur.uniforms;
      if (a === 2) {
        u.map.value = this.glows[0].texture;
        u.dir.value.set(1 / A.width, 0);
        this.pass(mats.blur, A);
      }
      for (let i = 0; i < 2; i++) {
        u.map.value = A.texture;
        u.dir.value.set((1 + i) / A.width, 0);
        this.pass(mats.blur, B);
        u.map.value = B.texture;
        u.dir.value.set(0, (1 + i) / A.height);
        this.pass(mats.blur, A);
      }
    }
    const f = mats.final.uniforms;
    f.useAo.value = this.lite ? 0 : 1;
    f.aopx.value.set(2 / this.w, 2 / this.h);
    f.vig.value = this.vignette;
    f.sat.value = this.saturation;
    r.setRenderTarget(null);
    if (tiles.length > 1) r.clear();
    r.setScissorTest(true);
    tiles.forEach(({ rect: q }, i) => {
      f.box.value.copy(boxes[i]);
      r.setViewport(0, 0, W, H);
      r.setScissor(q.x, H - q.y - q.h, q.w, q.h);
      this.pass(mats.final, null);
    });
    r.setScissorTest(false);
    r.autoClear = auto;
    r.shadowMap.autoUpdate = shadows;
  }
}
