/* ---------------------------------------------------------------------------
   scene.js — the WebGL world.

   Sun-centred, y-up; the ecliptic is the XZ plane. 1 au ≈ 16 units (artistic
   scale). Exposes a `state` object that the scroll choreography tweens and a
   per-frame `update()`.
--------------------------------------------------------------------------- */

import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

export const AU = 16;
const EARTH_R = AU;
const NKO_LIFT = 5.2;
const IDEAL_LIFT = 6.9;
const SUN_R = 2.3;
const SAIL_SIZE = 1.9; // boom length (centre -> tip)

/* ----------------------------------------------------------- glsl helpers */
const SIMPLEX = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
float fbm(vec3 p){
  float f=0.0, a=0.55;
  for(int i=0;i<5;i++){ f+=a*snoise(p); p*=2.04; a*=0.52; }
  return f;
}`;

/* ------------------------------------------------------------ small utils */
function radialTexture(stops, size = 256) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) g.addColorStop(o, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function registerFade(root) {
  root.traverse((o) => {
    if (o.material) {
      o.material.transparent = true;
      o.userData.baseOpacity = o.material.opacity;
    }
  });
}
function setGroupOpacity(root, k) {
  root.visible = k > 0.004;
  if (!root.visible) return;
  root.traverse((o) => {
    if (o.material && o.userData.baseOpacity !== undefined) {
      o.material.opacity = o.userData.baseOpacity * k;
    }
  });
}

function viridis(t) {
  const stops = [
    [0.0, 0x440154], [0.25, 0x3b528b], [0.5, 0x21918c],
    [0.75, 0x5ec962], [1.0, 0xfde725],
  ];
  t = Math.min(Math.max(t, 0), 1);
  for (let i = 0; i < stops.length - 1; i++) {
    if (t <= stops[i + 1][0]) {
      const f = (t - stops[i][0]) / (stops[i + 1][0] - stops[i][0]);
      return new THREE.Color(stops[i][1]).lerp(new THREE.Color(stops[i + 1][1]), f);
    }
  }
  return new THREE.Color(stops.at(-1)[1]);
}

/* ================================================================== scene */
export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x04050 + 7);
  scene.background = new THREE.Color(0x040507);

  const camera = new THREE.PerspectiveCamera(42, 2, 0.1, 4000);
  camera.position.set(-2, 2.2, 30);

  /* -------------------------------------------------- environment (PBR) */
  {
    const env = new THREE.Scene();
    const sunBall = new THREE.Mesh(
      new THREE.SphereGeometry(6, 16, 16),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(8.0, 5.2, 2.6) })
    );
    sunBall.position.set(-30, 6, 18);
    env.add(sunBall);
    const fill = new THREE.Mesh(
      new THREE.SphereGeometry(10, 16, 16),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.08, 0.14) })
    );
    fill.position.set(34, -10, -20);
    env.add(fill);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(env, 0.035).texture;
    pmrem.dispose();
  }

  /* ------------------------------------------------------------ lighting */
  const sunLight = new THREE.PointLight(0xffd9a0, 4200, 0, 2);
  scene.add(sunLight);
  scene.add(new THREE.AmbientLight(0x223044, 0.5));
  scene.add(new THREE.HemisphereLight(0x36404f, 0x0a0705, 0.5));

  /* ----------------------------------------------------------- starfield */
  const stars = (() => {
    const N = 5200;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const size = new Float32Array(N);
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const r = 420 + Math.random() * 1400;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pos[3 * i] = r * Math.sin(ph) * Math.cos(th);
      pos[3 * i + 1] = r * Math.cos(ph);
      pos[3 * i + 2] = r * Math.sin(ph) * Math.sin(th);
      const warm = Math.random();
      c.setHSL(warm < 0.72 ? 0.6 : 0.09, warm < 0.72 ? 0.25 : 0.5,
        0.55 + Math.random() * 0.4);
      col.set([c.r, c.g, c.b], 3 * i);
      size[i] = Math.pow(Math.random(), 2.6) * 9 + 1.6;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: new THREE.TextureLoader().load("/textures/star.png") } },
      vertexShader: /* glsl */ `
        attribute float aSize; attribute vec3 color; varying vec3 vC;
        void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.0);
          gl_PointSize=aSize*(340.0/-mv.z); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; varying vec3 vC;
        void main(){ vec4 t=texture2D(uMap,gl_PointCoord);
          gl_FragColor=vec4(vC*t.rgb, t.a*0.9); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(g, m);
    scene.add(pts);
    return pts;
  })();

  /* ----------------------------------------------------------------- sun */
  const sunUniforms = { uTime: { value: 0 } };
  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(SUN_R, 96, 96),
    new THREE.ShaderMaterial({
      uniforms: sunUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vP; varying vec3 vW;
        void main(){ vN=normal; vP=position;
          vW=(modelMatrix*vec4(position,1.0)).xyz;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        ${SIMPLEX}
        uniform float uTime; varying vec3 vN; varying vec3 vP; varying vec3 vW;
        void main(){
          vec3 p = normalize(vP);
          float t = uTime*0.045;
          float n = fbm(p*3.1 + vec3(t, -t*0.7, t*0.4));
          float cells = fbm(p*8.5 - vec3(t*1.6, t, -t*0.5));
          float m = smoothstep(-0.55, 0.85, n) + 0.35*cells;
          vec3 deep  = vec3(0.55, 0.13, 0.02);
          vec3 mid   = vec3(1.00, 0.45, 0.08);
          vec3 hot   = vec3(1.00, 0.83, 0.55);
          vec3 white = vec3(1.00, 0.97, 0.90);
          vec3 col = mix(deep, mid, smoothstep(0.0,0.55,m));
          col = mix(col, hot, smoothstep(0.5,1.0,m));
          col = mix(col, white, smoothstep(0.95,1.35,m));
          // limb darkening
          vec3 vDir = normalize(cameraPosition - vW);
          float mu = clamp(dot(normalize(vN), vDir), 0.0, 1.0);
          col *= 0.42 + 0.58*pow(mu, 0.55);
          gl_FragColor = vec4(col*1.9, 1.0);
        }`,
    })
  );
  scene.add(sun);

  const coronaTex = radialTexture([
    [0, "rgba(255,190,110,0.85)"], [0.18, "rgba(255,150,60,0.45)"],
    [0.45, "rgba(255,110,40,0.13)"], [1, "rgba(255,90,30,0)"],
  ], 512);
  const coronaInner = new THREE.Sprite(new THREE.SpriteMaterial({
    map: coronaTex, blending: THREE.AdditiveBlending, depthWrite: false,
    opacity: 0.95,
  }));
  coronaInner.scale.setScalar(SUN_R * 4.6);
  scene.add(coronaInner);
  const coronaOuter = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture([
      [0, "rgba(255,170,90,0.34)"], [0.35, "rgba(255,130,60,0.1)"],
      [1, "rgba(255,90,40,0)"],
    ], 512),
    blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5,
  }));
  coronaOuter.scale.setScalar(SUN_R * 10.5);
  scene.add(coronaOuter);

  /* ------------------------------------------------------------ ecliptic */
  const ecliptic = new THREE.Group();
  {
    const ringMat = () => new THREE.LineBasicMaterial({
      color: 0xcfc8ba, transparent: true, opacity: 0.13,
    });
    for (const r of [AU * 0.45, AU * 0.7, AU, AU * 1.35, AU * 1.75]) {
      const pts = [];
      for (let i = 0; i <= 220; i++) {
        const a = (i / 220) * Math.PI * 2;
        pts.push(new THREE.Vector3(r * Math.cos(a), 0, r * Math.sin(a)));
      }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
        ringMat());
      if (Math.abs(r - EARTH_R) < 0.01) { line.material.opacity = 0.42; line.material.color.set(0xd8e4ee); }
      ecliptic.add(line);
    }
    for (let s = 0; s < 16; s++) {
      const a = (s / 16) * Math.PI * 2;
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(Math.cos(a) * AU * 0.32, 0, Math.sin(a) * AU * 0.32),
        new THREE.Vector3(Math.cos(a) * AU * 1.75, 0, Math.sin(a) * AU * 1.75),
      ]);
      const m = new THREE.LineBasicMaterial({ color: 0xcfc8ba, transparent: true, opacity: 0.05 });
      ecliptic.add(new THREE.Line(g, m));
    }
    // Earth marker
    const earth = new THREE.Group();
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.34, 32, 32),
      new THREE.MeshStandardMaterial({
        color: 0x2d5f8a, emissive: 0x14304a, emissiveIntensity: 0.7,
        roughness: 0.55, metalness: 0.1, transparent: true,
      }));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: radialTexture([[0, "rgba(140,190,240,0.65)"], [1, "rgba(140,190,240,0)"]]),
      blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.8,
    }));
    glow.scale.setScalar(2.1);
    earth.add(globe, glow);
    earth.position.set(EARTH_R, 0, 0);
    earth.name = "earth";
    ecliptic.add(earth);
    registerFade(ecliptic);
    setGroupOpacity(ecliptic, 0);
    scene.add(ecliptic);
  }

  /* ------------------------------------------------- displaced-orbit rings */
  const nko = new THREE.Group();
  const nkoRing = (() => {
    const curve = new THREE.EllipseCurve(0, 0, EARTH_R * 0.97, EARTH_R * 0.97);
    const pts2 = curve.getPoints(240).map((p) => new THREE.Vector3(p.x, 0, p.y));
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts2, true), 260, 0.055, 10, true),
      new THREE.MeshBasicMaterial({ color: 0xf0b264, transparent: true, opacity: 0.92 })
    );
    const halo = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts2, true), 260, 0.22, 10, true),
      new THREE.MeshBasicMaterial({
        color: 0xe0a458, transparent: true, opacity: 0.16,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    const g = new THREE.Group();
    g.add(tube, halo);
    return g;
  })();
  nko.add(nkoRing);

  const idealRing = (() => {
    const pts = [];
    for (let i = 0; i <= 200; i++) {
      const a = (i / 200) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * EARTH_R * 0.97, 0, Math.sin(a) * EARTH_R * 0.97));
    }
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineDashedMaterial({
        color: 0x9fb6c8, transparent: true, opacity: 0.5,
        dashSize: 0.9, gapSize: 0.55,
      })
    );
    line.computeLineDistances();
    return line;
  })();
  nko.add(idealRing);
  registerFade(nko);
  setGroupOpacity(nko, 0);
  scene.add(nko);

  /* ------------------------------------------------------------ sail model */
  const sailCarrier = new THREE.Group(); // moves along the ring
  const sail = new THREE.Group();
  {
    const normalMap = new THREE.TextureLoader().load("/textures/sail-normal.webp");
    normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
    normalMap.repeat.set(1.6, 1.6);

    const membraneMat = new THREE.MeshPhysicalMaterial({
      color: 0xcfd3dc, metalness: 0.8, roughness: 0.28,
      normalMap, normalScale: new THREE.Vector2(0.45, 0.45),
      envMapIntensity: 2.4, side: THREE.DoubleSide, transparent: true,
      clearcoat: 0.3, clearcoatRoughness: 0.35,
    });

    // one triangular quadrant: centre -> two adjacent boom tips, tessellated
    function quadrant(rot) {
      const n = 18;
      const A = new THREE.Vector2(Math.cos(Math.PI / 4), Math.sin(Math.PI / 4)).multiplyScalar(SAIL_SIZE);
      const B = new THREE.Vector2(Math.cos(-Math.PI / 4), Math.sin(-Math.PI / 4)).multiplyScalar(SAIL_SIZE);
      const verts = [], uvs = [], idx = [];
      const rows = [];
      for (let i = 0; i <= n; i++) {
        const row = [];
        for (let j = 0; j <= i; j++) {
          const u = i / n;
          const v = i === 0 ? 0.5 : j / i;
          const p = new THREE.Vector2().lerpVectors(A, B, v).multiplyScalar(u * 0.965);
          // gentle billow, deepest at the outer mid-edge
          const billow = 0.13 * Math.pow(u, 1.6) * (1 - Math.abs(2 * v - 1));
          verts.push(p.x, p.y, -billow);
          uvs.push(u, v);
          row.push(verts.length / 3 - 1);
        }
        rows.push(row);
      }
      for (let i = 1; i <= n; i++) {
        for (let j = 0; j < i; j++) {
          const a = rows[i][j], b = rows[i][j + 1], c = rows[i - 1][Math.min(j, i - 1)];
          idx.push(a, b, c);
          if (j < i - 1) idx.push(b, rows[i - 1][j + 1], c);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, membraneMat.clone());
      mesh.rotation.z = rot;
      return mesh;
    }
    for (let k = 0; k < 4; k++) sail.add(quadrant((k * Math.PI) / 2));

    const boomMat = new THREE.MeshStandardMaterial({
      color: 0x2c2e33, metalness: 0.7, roughness: 0.45, transparent: true,
    });
    for (let k = 0; k < 4; k++) {
      const boom = new THREE.Mesh(
        new THREE.CylinderGeometry(0.016, 0.016, SAIL_SIZE, 8), boomMat.clone());
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      boom.position.set((Math.cos(a) * SAIL_SIZE) / 2, (Math.sin(a) * SAIL_SIZE) / 2, 0.012);
      boom.rotation.z = a - Math.PI / 2;
      sail.add(boom);
    }
    const bus = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.22, 0.3),
      new THREE.MeshStandardMaterial({
        color: 0xb9962f, metalness: 0.75, roughness: 0.38,
        emissive: 0x2a1f05, transparent: true,
      })
    );
    bus.position.z = 0.17;
    sail.add(bus);
    const dish = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.34, 6),
      new THREE.MeshStandardMaterial({ color: 0x888a92, metalness: 0.8, roughness: 0.3, transparent: true })
    );
    dish.rotation.x = Math.PI / 2;
    dish.position.z = 0.42;
    sail.add(dish);
  }
  sailCarrier.add(sail);
  registerFade(sailCarrier);
  scene.add(sailCarrier);

  /* --------------------------------------------------------- thrust cone */
  const cone = new THREE.Group();
  {
    const half = THREE.MathUtils.degToRad(55.5);
    const L = 2.4;
    const r = Math.tan(half) * L;
    const cg = new THREE.ConeGeometry(r, L, 72, 1, true);
    cg.translate(0, -L / 2, 0);
    cg.rotateX(Math.PI / 2); // axis -> +z
    const coneMesh = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({
      color: 0xe0a458, transparent: true, opacity: 0.05,
      side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(r, 0.018, 8, 90),
      new THREE.MeshBasicMaterial({ color: 0xf4c076, transparent: true, opacity: 0.8 })
    );
    rim.position.z = L;
    const idealRim = new THREE.Mesh(
      new THREE.TorusGeometry(r * 1.75, 0.01, 8, 110),
      new THREE.MeshBasicMaterial({ color: 0x9fb6c8, transparent: true, opacity: 0.28 })
    );
    idealRim.position.z = L * 0.4;
    // thrust vector that sweeps inside the cone
    const arrowGroup = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 2.4, 8),
      new THREE.MeshBasicMaterial({ color: 0xf4c076, transparent: true, opacity: 0.95 })
    );
    shaft.position.y = 1.2;
    const head = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.28, 12),
      new THREE.MeshBasicMaterial({ color: 0xf4c076, transparent: true, opacity: 0.95 })
    );
    head.position.y = 2.52;
    arrowGroup.add(shaft, head);
    arrowGroup.rotation.x = Math.PI / 2;
    arrowGroup.name = "arrow";
    cone.add(coneMesh, rim, idealRim, arrowGroup);
    registerFade(cone);
    setGroupOpacity(cone, 0);
    sailCarrier.add(cone);
  }

  /* ------------------------------------------------------------- photons */
  const photons = (() => {
    const N = 420;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3);
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const dotTex = radialTexture([
      [0, "rgba(255,224,170,1)"], [0.4, "rgba(255,200,130,0.55)"],
      [1, "rgba(255,180,100,0)"],
    ], 64);
    const m = new THREE.PointsMaterial({
      color: 0xffd9a0, size: 0.065, map: dotTex, transparent: true,
      opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false,
      sizeAttenuation: true, alphaTest: 0.02,
    });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    pts.userData.seed = Array.from({ length: N }, () => ({
      t: Math.random(), off: new THREE.Vector3(
        (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.6),
      speed: 0.35 + Math.random() * 0.5,
    }));
    scene.add(pts);
    return pts;
  })();

  /* ------------------------------------------------------ pareto data land */
  const pareto = new THREE.Group();
  pareto.position.set(150, 46, -120);
  pareto.visible = false;
  const paretoInner = new THREE.Group();
  pareto.add(paretoInner);
  let paretoCount = 0;
  const paretoMesh = { current: null };
  fetch("/data/pareto.json").then((r) => r.json()).then(({ points, ceiling }) => {
    const W = 24, H = 13, D = 0.0;
    const lo = Math.log10(5), hi = Math.log10(150);
    const X = (s) => ((Math.log10(s) - lo) / (hi - lo)) * W - W / 2;
    const Y = (z) => (z / 0.115) * H - H / 2;
    const tfMin = 0.15, tfMax = 0.4;

    const geo = new THREE.SphereGeometry(0.085, 10, 10);
    const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95 });
    const inst = new THREE.InstancedMesh(geo, mat, points.length);
    const mtx = new THREE.Matrix4();
    points.forEach(([s, z, tf], i) => {
      mtx.makeTranslation(X(s), Y(z), (Math.random() - 0.5) * 0.4);
      inst.setMatrixAt(i, mtx);
      inst.setColorAt(i, viridis((tf - tfMin) / (tfMax - tfMin)).multiplyScalar(1.6));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    paretoInner.add(inst);
    paretoMesh.current = inst;
    paretoCount = points.length;

    // ceiling curve
    const cpts = ceiling.filter(([s, z]) => z > 0.0005)
      .map(([s, z]) => new THREE.Vector3(X(s), Y(z), 0));
    const cl = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(cpts),
      new THREE.LineBasicMaterial({ color: 0xe0a458, transparent: true, opacity: 0.9 })
    );
    paretoInner.add(cl);

    // axes frame
    const frameM = new THREE.LineBasicMaterial({ color: 0xcfc8ba, transparent: true, opacity: 0.22 });
    const frame = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-W / 2, H / 2, 0), new THREE.Vector3(-W / 2, -H / 2, 0),
      new THREE.Vector3(W / 2, -H / 2, 0),
    ]);
    paretoInner.add(new THREE.Line(frame, frameM));
    for (const s of [5, 10, 20, 50, 100]) {
      const tick = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(X(s), -H / 2, 0), new THREE.Vector3(X(s), -H / 2 - 0.45, 0)]);
      paretoInner.add(new THREE.Line(tick, frameM.clone()));
    }
    registerFade(pareto);
    setGroupOpacity(pareto, 0);
  });
  scene.add(pareto);

  /* ------------------------------------------------------------- composer */
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.6, 0.85);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* -------------------------------------------------------- driveable state */
  const state = {
    cam: { px: -2, py: 2.2, pz: 30, tx: -11, ty: 1.2, tz: 0 },
    sailFocus: 0,        // 0 = free camera, 1 = camera rides beside the sail
    chaseDist: 1,        // scales the chase-camera offset
    sailOrbit: 0.62,     // angle of the sail on the ring (radians / 2π)
    sailSpin: 0,
    nkoLift: 0,          // 0 = rings in ecliptic, 1 = raised
    eclipticK: 0,
    nkoK: 0,
    sailK: 0,
    coneK: 0,
    photonK: 0,
    paretoK: 0,
    solarK: 1,           // master fade for the solar system tableau
    sunScale: 1,
  };

  const camPos = camera.position.clone();
  const camTgt = new THREE.Vector3(state.cam.tx, state.cam.ty, state.cam.tz);
  const _v1 = new THREE.Vector3();
  const _v2 = new THREE.Vector3();

  function sailRingPosition(out, angle) {
    out.set(Math.cos(angle) * EARTH_R * 0.97,
      state.nkoLift * NKO_LIFT,
      Math.sin(angle) * EARTH_R * 0.97);
    return out;
  }

  /* ---------------------------------------------------------------- update */
  const clock = new THREE.Clock();
  function update() {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    sunUniforms.uTime.value = t;

    // rings lift
    nkoRing.position.y = state.nkoLift * NKO_LIFT;
    idealRing.position.y = state.nkoLift * IDEAL_LIFT;

    // Earth drifts along its orbit
    const earth = ecliptic.getObjectByName("earth");
    if (earth) {
      const a = t * 0.03 + 0.6;
      earth.position.set(Math.cos(a) * EARTH_R, 0, Math.sin(a) * EARTH_R);
    }

    // sail on ring, equilibrium attitude: normal tilted ~35deg from sun line
    const ang = state.sailOrbit * Math.PI * 2 + t * 0.008;
    sailRingPosition(sailCarrier.position, ang);
    _v1.copy(sailCarrier.position).normalize(); // sun line (away from sun)
    _v2.set(0, 1, 0);
    const nrm = _v1.clone().multiplyScalar(Math.cos(0.6))
      .add(_v2.clone().multiplyScalar(Math.sin(0.6))).normalize();
    const look = sailCarrier.position.clone().add(nrm);
    sailCarrier.up.copy(_v1.clone().cross(new THREE.Vector3(0, 1, 0)).normalize());
    sailCarrier.lookAt(look);
    sail.rotation.z = state.sailSpin + t * 0.02;

    // thrust-vector sweep inside the cone
    const arrow = cone.getObjectByName("arrow");
    if (arrow && cone.visible) {
      const sweep = Math.sin(t * 0.5) * THREE.MathUtils.degToRad(50);
      arrow.rotation.set(Math.PI / 2 + Math.cos(t * 0.33) * 0.28, 0, sweep);
    }

    // photons: sun -> sail corridor, then mirror off the membrane
    if (photons.material.opacity > 0.005) {
      const posAttr = photons.geometry.attributes.position;
      const sailP = sailCarrier.position;
      const dir = _v1.copy(sailP).normalize();
      const refl = _v2.copy(dir).sub(nrm.clone().multiplyScalar(2 * dir.dot(nrm)));
      const seeds = photons.userData.seed;
      const span = sailP.length();
      for (let i = 0; i < seeds.length; i++) {
        const s = seeds[i];
        s.t += dt * s.speed * 0.14;
        if (s.t > 1) s.t -= 1;
        const half = i % 2 === 0;
        if (half) {
          const d = s.t * span;
          posAttr.setXYZ(i,
            dir.x * d + s.off.x * (0.25 + s.t),
            dir.y * d + s.off.y * (0.25 + s.t),
            dir.z * d + s.off.z * (0.25 + s.t));
        } else {
          const d = s.t * 7;
          posAttr.setXYZ(i,
            sailP.x + refl.x * d + s.off.x * 0.3,
            sailP.y + refl.y * d + s.off.y * 0.3,
            sailP.z + refl.z * d + s.off.z * 0.3);
        }
      }
      posAttr.needsUpdate = true;
    }
    photons.material.opacity = state.photonK * 0.5;

    // pareto slow rotation + staged reveal
    if (pareto.visible) {
      paretoInner.rotation.y = Math.sin(t * 0.1) * 0.22;
      paretoInner.rotation.x = Math.sin(t * 0.07) * 0.06;
    }

    // group fades
    setGroupOpacity(ecliptic, state.eclipticK * state.solarK);
    setGroupOpacity(nko, state.nkoK * state.solarK);
    setGroupOpacity(sailCarrier, state.sailK * state.solarK);
    setGroupOpacity(cone, state.coneK * state.solarK);
    setGroupOpacity(pareto, state.paretoK);
    coronaInner.material.opacity = 0.95 * state.solarK;
    coronaOuter.material.opacity = 0.8 * state.solarK;
    sun.scale.setScalar(state.sunScale);
    coronaInner.position.copy(sun.position);
    coronaOuter.position.copy(sun.position);
    stars.material.opacity = 1;

    // camera rig: free view blended toward a sail-chase view
    const instant = state.__instant;
    state.__instant = false;
    const free = _v1.set(state.cam.px, state.cam.py, state.cam.pz);
    if (state.sailFocus > 0.001) {
      const chase = sailCarrier.position.clone()
        .add(new THREE.Vector3(4.2, 2.4, -7.6)
          .multiplyScalar(state.chaseDist)
          .applyQuaternion(sailCarrier.quaternion));
      free.lerp(chase, state.sailFocus);
      // frame the sail left-of-centre so the text column stays clear
      const shiftedTgt = sailCarrier.position.clone().add(
        new THREE.Vector3(2.1, 0.3, 0).applyQuaternion(sailCarrier.quaternion));
      camTgt.lerp(shiftedTgt, Math.min(1, state.sailFocus * 1.2));
    }
    camTgt.lerp(_v2.set(state.cam.tx, state.cam.ty, state.cam.tz),
      1 - Math.min(1, state.sailFocus * 1.2));
    const k = instant ? 1 : 1 - Math.exp(-dt * 4.2);
    camPos.lerp(free, k);
    camera.position.copy(camPos);
    camera.lookAt(camTgt);

    composer.render();
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.resolution.set(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  addEventListener("resize", resize);

  return { state, update, resize, camera, paretoPosition: pareto.position };
}
