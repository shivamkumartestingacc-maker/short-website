(() => {
'use strict';

/* ---------- constants ---------- */
const ASPECT = 0.72;              // paper width / height
const GW = 150, GH = 208, N = GW * GH; // burn grid
const SPEED = +(document.querySelector('[data-burn]') || {dataset: {}}).dataset.speed || 1;   // data-speed="1.5" burns faster
const BURN_T = 4.5 / SPEED;       // seconds from ignition to burn value 1
const HOLE = 0.555;               // burn value at which paper is gone (matches shader)
const FINALE_AT = 0.62;           // burnt fraction that triggers the finale
const TW = 1100, TH = Math.round(TW / ASPECT); // paper texture size

// host element: <body data-burn> fills the window; <div data-burn="embed"> is driven by script via window.Burn
const host = document.querySelector('[data-burn]') || document.body;
const embed = host.dataset.burn === 'embed';
const PH = +host.dataset.paperH || .84, PW = +host.dataset.paperW || .94;   // paper size as share of host height / width
const glc = document.getElementById('gl');
const fxc = document.getElementById('fx');
const fx = fxc.getContext('2d');
const hintEl = document.getElementById('hint') || document.createElement('div');
const endEl = document.getElementById('end') || document.createElement('div');
const isTouch = matchMedia('(pointer: coarse)').matches;

const gl = glc.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
if (!gl) { hintEl.textContent = 'This experience needs a browser with WebGL2.'; hintEl.style.opacity = 1; return; }

/* ---------- seeded random + value noise ---------- */
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash2(i, j, s) { const h = Math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x, y, s) {
  const i = Math.floor(x), j = Math.floor(y); let fx_ = x - i, fy = y - j;
  fx_ = fx_ * fx_ * (3 - 2 * fx_); fy = fy * fy * (3 - 2 * fy);
  const a = hash2(i, j, s), b = hash2(i + 1, j, s), c = hash2(i, j + 1, s), d = hash2(i + 1, j + 1, s);
  return a + (b - a) * fx_ + (c - a) * fy + (a - b - c + d) * fx_ * fy;
}
function fbm(x, y, s) { let v = 0, a = .5; for (let o = 0; o < 4; o++) { v += a * vnoise(x, y, s + o * 13); x *= 2.03; y *= 2.03; a *= .5; } return v / .9375; }

/* ---------- paper texture (2D canvas, generated once) ---------- */
const SHORT = new URLSearchParams(location.search).has('short');   // ?short: a three-line note for quick demos
const PARAS = SHORT ? [
  { indent: 0,  gap: 0, t: 'Years of honing my taste, and now a prompt makes it in seconds.' },
  { indent: 40, gap: 1, t: 'Was my taste ever the skill, or just the hours spent on the tools?' },
  { indent: 0,  gap: 1, t: 'What I still bring that a prompt cannot, I am not sure anymore.' },
] : [
  { indent: 0,  gap: 0, t: 'Years of honing my taste, and now a prompt makes it in seconds.' },
  { indent: 40, gap: 1, t: "Was my taste ever the skill, or just the hours spent on the tools?" },
  { indent: 0,  gap: 1, t: 'AI makes the first draft, then a hundred more. Where do I fit in?' },
  { indent: 18, gap: 1, t: 'I spent ~years~ hours learning to see what works. Now it looks like a shortcut.' },
  { indent: 60, gap: 0, t: 'Layoffs everywhere. Every job wants the thing I just spent years on.' },
  { indent: 0,  gap: 1, t: 'Maybe the craft was never the point. Maybe it was the feeling of making it.' },
  { indent: 0,  gap: 1, t: 'What I still bring that a prompt cannot, I am not sure anymore.' },
];

function paperOutline(ctx, rnd) {
  const m = 14, pts = [];
  const edge = (x0, y0, x1, y1, steps) => {
    for (let s = 0; s < steps; s++) {
      const t = s / steps, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      const nx = -(y1 - y0), ny = x1 - x0, l = Math.hypot(nx, ny);
      const j = (rnd() - .5) * 2.4 + Math.sin(t * 9 + x0) * 1.2;
      pts.push([x + nx / l * j, y + ny / l * j]);
    }
  };
  edge(m, m, TW - m, m + 3, 70); edge(TW - m, m + 3, TW - m - 2, TH - m, 90);
  edge(TW - m - 2, TH - m, m + 2, TH - m - 2, 70); edge(m + 2, TH - m - 2, m, m, 90);
  ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath();
}

function makePaper() {
  const rnd = mulberry32(7);
  const c = document.createElement('canvas'); c.width = TW; c.height = TH;
  const ctx = c.getContext('2d');

  // base sheet
  paperOutline(ctx, rnd);
  const g = ctx.createLinearGradient(0, 0, TW, TH);
  g.addColorStop(0, '#f3ebd8'); g.addColorStop(.55, '#eee4cf'); g.addColorStop(1, '#e6dbc2');
  ctx.fillStyle = g; ctx.fill();
  ctx.save(); ctx.clip();
  ctx.globalCompositeOperation = 'source-atop';

  // blotches + age stains
  for (let i = 0; i < 26; i++) {
    const x = rnd() * TW, y = rnd() * TH, r = 80 + rnd() * 260;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, `rgba(${150 + rnd() * 40 | 0},${115 + rnd() * 30 | 0},70,${.025 + rnd() * .03})`);
    rg.addColorStop(1, 'rgba(150,120,70,0)');
    ctx.fillStyle = rg; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // faint coffee ring
  ctx.strokeStyle = 'rgba(140,100,55,.07)'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.arc(TW * .82, TH * .9, 92, 0.3, 5.6); ctx.stroke();
  ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(130,90,50,.06)';
  ctx.beginPath(); ctx.arc(TW * .82 + 3, TH * .9 - 2, 84, 0, 6.28); ctx.stroke();
  // fibres
  for (let i = 0; i < 700; i++) {
    const x = rnd() * TW, y = rnd() * TH, a = rnd() * 6.28, l = 6 + rnd() * 18;
    ctx.strokeStyle = `rgba(120,100,70,${.03 + rnd() * .05})`; ctx.lineWidth = .6 + rnd() * .6;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a + 1) * l * .5, y + Math.sin(a + 1) * l * .5, x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  // horizontal fold crease
  const fy = TH * .47;
  ctx.fillStyle = 'rgba(110,90,60,.07)'; ctx.fillRect(0, fy, TW, 2);
  ctx.fillStyle = 'rgba(255,255,250,.22)'; ctx.fillRect(0, fy + 2, TW, 2);

  // ruled lines + margin
  const left = 168, right = TW - 92, top = 230, lh = 64;
  ctx.lineWidth = 1.6;
  for (let y = top + 9; y < TH - 70; y += lh) {
    ctx.strokeStyle = `rgba(80,118,178,${.17 + rnd() * .06})`;
    ctx.beginPath(); ctx.moveTo(30, y); ctx.lineTo(TW - 30, y + (rnd() - .5)); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(205,85,85,.30)'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.moveTo(left - 34, 20); ctx.lineTo(left - 33, TH - 20); ctx.stroke();

  // edge darkening
  const vg = ctx.createRadialGradient(TW / 2, TH / 2, TH * .32, TW / 2, TH / 2, TH * .78);
  vg.addColorStop(0, 'rgba(120,90,50,0)'); vg.addColorStop(1, 'rgba(120,85,45,.22)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, TW, TH);
  ctx.restore();
  paperOutline(ctx, mulberry32(7));
  ctx.strokeStyle = 'rgba(150,120,80,.35)'; ctx.lineWidth = 2.5; ctx.stroke();

  // handwriting on its own layer, then multiplied into the paper
  const ink = document.createElement('canvas'); ink.width = TW; ink.height = TH;
  writeWorries(ink.getContext('2d'), rnd, left, right, top, lh);
  ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(ink, 0, 0);
  ctx.globalCompositeOperation = 'source-over';

  // pixel grain over everything
  const img = ctx.getImageData(0, 0, TW, TH), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const n = (Math.random() - .5) * 13;
    d[i] += n; d[i + 1] += n; d[i + 2] += n * .9;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function writeWorries(ic, rnd, left, right, top, lh) {
  const FS = 46;
  const inkCol = () => `rgb(${22 + rnd() * 10 | 0},${40 + rnd() * 14 | 0},${112 + rnd() * 28 | 0})`;
  ic.textBaseline = 'alphabetic';
  const charW = (ch, size) => { ic.font = `500 ${size}px Caveat, 'Segoe Print', cursive`; return ic.measureText(ch).width; };

  // little note in the corner
  ic.save(); ic.translate(TW - 300, 150); ic.rotate(-.03);
  ic.font = `400 40px Caveat, cursive`; ic.fillStyle = inkCol(); ic.globalAlpha = .85; ic.fillText('3:07 am', 0, 0);
  ic.restore();

  let line = 0;
  for (const p of PARAS) {
    line += p.gap;
    let x = left + p.indent + rnd() * 8;
    const lineSlope = () => (rnd() - .5) * .012;
    let slope = lineSlope(), lineStartX = x, pressure = .86 + rnd() * .12;
    for (const raw of p.t.split(' ')) {
      const crossed = raw.startsWith('~');
      const word = crossed ? raw.slice(1, -1) : raw;
      const w = [...word].reduce((s, ch) => s + charW(ch, FS) * .97, 0);
      if (x + w > right) { line++; x = left + rnd() * 10; lineStartX = x; slope = lineSlope(); pressure = .86 + rnd() * .12; }
      const baseY = top + line * lh;
      const wordRot = (rnd() - .5) * .035;
      const startX = x;
      ic.fillStyle = inkCol();
      for (const ch of word) {
        const size = FS * (.95 + rnd() * .09);
        const y = baseY + (x - lineStartX) * slope + (rnd() - .5) * 2.4 + Math.sin(x * .013 + line) * 1.6;
        ic.save(); ic.translate(x, y); ic.rotate(wordRot + (rnd() - .5) * .07);
        ic.font = `${rnd() < .3 ? 600 : 500} ${size}px Caveat, 'Segoe Print', cursive`;
        ic.globalAlpha = Math.min(1, pressure + (rnd() - .5) * .14);
        ic.fillText(ch, 0, 0);
        ic.restore();
        x += charW(ch, size) * .97;
      }
      if (crossed) {
        ic.strokeStyle = inkCol(); ic.lineWidth = 2.6; ic.globalAlpha = .9; ic.lineCap = 'round';
        const y0 = baseY + (startX - lineStartX) * slope - FS * .24;
        ic.beginPath(); ic.moveTo(startX - 4, y0 + (rnd() - .5) * 4);
        for (let k = 0; k < 4; k++) {
          const xe = k % 2 ? startX - 2 : x + 2;
          ic.quadraticCurveTo((startX + x) / 2, y0 + (rnd() - .5) * FS * .28, xe, y0 + (rnd() - .5) * FS * .22);
        }
        ic.stroke(); ic.globalAlpha = 1;
      } else if (rnd() < .07) { // ballpoint blob
        ic.globalAlpha = .55; ic.beginPath(); ic.arc(x - 2, baseY - 3, 2.2, 0, 6.28); ic.fill(); ic.globalAlpha = 1;
      }
      x += FS * (.28 + rnd() * .1);
    }
    line++;
  }
  // broken ballpoint strokes
  ic.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 26000; i++) { ic.globalAlpha = .25 + rnd() * .5; ic.fillRect(rnd() * TW, rnd() * TH, 1.2, 1.2); }
  ic.globalCompositeOperation = 'source-over'; ic.globalAlpha = 1;
}

/* ---------- WebGL ---------- */
const VS = `#version 300 es
in vec2 aUV;
uniform mat3 uR; uniform vec3 uT; uniform vec2 uSize, uView;
uniform float uD, uTime, uFlutter, uMode, uCurl;
uniform vec3 uGust;   // xy = where the air hits (uv), z = strength
uniform vec4 uRect;   // uv bounds drawn (whole sheet, or one falling piece)
uniform vec2 uCenter; // uv that sits at uT
uniform sampler2D uBurn;
out vec2 vUV; out vec3 vP;
void main(){
  vec2 uv = mix(uRect.xy, uRect.zw, aUV);
  if (uMode > .5) uv = (uv - .5) * 1.14 + .5;           // shadow is a larger, softer quad
  vec3 p = vec3((uv - uCenter) * uSize, 0.);
  if (uMode < .5) {
    float b = textureLod(uBurn, uv, 0.).r;
    float lift = smoothstep(.12, .55, b);
    p.z += lift * lift * 24. * uCurl;                    // charred areas curl up off the sheet
    vec2 e = abs(uv - .5) * 2.;
    p.z += pow(max(e.x, e.y), 6.) * 5.;                  // edges lift a little
    float free = .35 + .65 * smoothstep(.0, .5, length(uv - vec2(.5, .62)));   // middle rests, corners float
    p.z += free * uFlutter * sin(uv.x * 5. + uTime * 1.6) * sin(uv.y * 3.5 + uTime * 1.1 + uv.x * 2.) * 5.;
    p.z += free * (sin(uv.y * 2.6 + uTime * .9) * sin(uv.x * 2.1 + uTime * .7) * 4. + sin(uv.x * 3. + uTime * .6) * 1.5);
    float gd = distance(uv * vec2(.72, 1.), uGust.xy * vec2(.72, 1.));
    p.z += uGust.z * free * 24. * exp(-gd * gd * 4.) * sin(gd * 14. - uTime * 8.);  // ripple pushed by passing air
  } else {
    p.z = -46.;
  }
  vec3 w = uR * p + uT;
  if (uMode > .5) w.xy += vec2(16., 26.);
  vUV = uv; vP = w;
  float s = uD / (uD - w.z);
  gl_Position = vec4(w.x / (uView.x * .5), -w.y / (uView.y * .5), 0., 1. / s);
}`;

const FS = `#version 300 es
precision highp float;
in vec2 vUV; in vec3 vP;
uniform sampler2D uPaper, uBurn, uOwner;
uniform float uTime, uMode, uAppear, uPiece;
out vec4 o;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++){ v += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return v; }
const float HOLE = ${HOLE};
void main(){
  if (uMode > .5) {
    float a = 0.;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
      vec2 q = vUV + vec2(float(i), float(j)) * .024;
      float inside = step(0., q.x) * step(q.x, 1.) * step(0., q.y) * step(q.y, 1.);
      a += inside * (1. - smoothstep(.42, .6, texture(uBurn, q).r));
    }
    a = a / 9. * .55 * uAppear;
    o = vec4(0., 0., 0., a);
    return;
  }
  if (uPiece > .5) { float ow = floor(texture(uOwner, vUV).r * 255. + .5); if (ow > .5 && abs(ow - uPiece) > .5) discard; }
  vec4 pc = texture(uPaper, vUV);
  float v = texture(uBurn, vUV).r;
  vec2 q = vUV * vec2(.72, 1.) * 14.;
  float n = fbm(q) + .35 * (noise(q * 7.) - .5);
  float b = v + (n - .5) * .34 * smoothstep(0., .06, v);

  vec3 col = pc.rgb;
  float sc = smoothstep(.02, .3, b);
  col = mix(col, vec3(.43, .27, .12) * (.75 + .45 * fbm(q * 3.)), sc * .9);   // scorch: ink vanishes under brown
  float ch = smoothstep(.24, .47, b);
  col = mix(col, vec3(.055, .043, .034) * (.8 + .5 * noise(q * 9.)), ch);       // char

  vec3 nrm = normalize(cross(dFdx(vP), dFdy(vP)));
  if (nrm.z < 0.) nrm = -nrm;
  col *= .8 + .28 * max(0., dot(nrm, normalize(vec3(-.35, -.45, .82))));

  float flick = .7 + .3 * noise(q * 2. + vec2(uTime * 2.3, -uTime * 3.1));
  float g = smoothstep(.40, .50, b) * (1. - smoothstep(.535, .565, b));
  vec3 gc = mix(vec3(.75, .1, .02), vec3(1., .62, .16), smoothstep(.44, .52, b));
  gc = mix(gc, vec3(1., .93, .72), smoothstep(.505, .55, b) * .75);
  col += gc * g * 2.3 * flick;                                                   // glowing burning rim
  float spark = pow(noise(q * 11. + uTime * .8), 9.) * ch * (1. - smoothstep(.45, .555, b));
  col += vec3(1., .4, .08) * spark * 3. * flick;                                 // embers in the char

  float a = pc.a * (1. - smoothstep(HOLE - .006, HOLE + .006, b)) * uAppear;
  if (a < .003) discard;
  o = vec4(col * a, a);
}`;

function shader(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
const prog = gl.createProgram();
gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
gl.linkProgram(prog);
if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
gl.useProgram(prog);
const U = {};
['uR','uT','uSize','uView','uD','uTime','uFlutter','uMode','uCurl','uBurn','uPaper','uAppear','uGust','uRect','uCenter','uOwner','uPiece']
  .forEach(n => U[n] = gl.getUniformLocation(prog, n));

// subdivided sheet so it can bend
const SX = 64, SY = 88;
const uvs = new Float32Array((SX + 1) * (SY + 1) * 2);
for (let j = 0, k = 0; j <= SY; j++) for (let i = 0; i <= SX; i++) { uvs[k++] = i / SX; uvs[k++] = j / SY; }
const idx = new Uint16Array(SX * SY * 6);
for (let j = 0, k = 0; j < SY; j++) for (let i = 0; i < SX; i++) {
  const a = j * (SX + 1) + i, b = a + 1, c = a + SX + 1, d = c + 1;
  idx.set([a, c, b, b, c, d], k); k += 6;
}
const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);
const aUV = gl.getAttribLocation(prog, 'aUV');
gl.enableVertexAttribArray(aUV); gl.vertexAttribPointer(aUV, 2, gl.FLOAT, false, 0, 0);
gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);

const paperTex = gl.createTexture();
gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
function gridTex(filter) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, GW, GH, 0, gl.RED, gl.UNSIGNED_BYTE, null);
  for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
    gl.texParameteri(gl.TEXTURE_2D, p, v);
  return t;
}
function upload(t, data) { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GW, GH, gl.RED, gl.UNSIGNED_BYTE, data); }
const burnTex = gridTex(gl.LINEAR), pieceTex = gridTex(gl.LINEAR), ownerTex = gridTex(gl.NEAREST);
gl.uniform1i(U.uPaper, 0); gl.uniform1i(U.uBurn, 1); gl.uniform1i(U.uOwner, 2);

/* ---------- burn simulation state ---------- */
const ign = new Float32Array(N);   // ignition time per cell (Infinity = never)
const res = new Float32Array(N);   // seconds the fire needs to cross into this cell
const tex = new Uint8Array(N);     // true burn value 0..255
const owner = new Uint8Array(N);   // 0 = main sheet, else id of the falling piece holding the cell
const texMain = new Uint8Array(N), texPiece = new Uint8Array(N);
let ownerDirty = false;
const freeIds = [];
const inF = new Uint8Array(N);
const burning = new Int32Array(N), charring = new Int32Array(N);
let frontier = [], nb = 0, nc = 0, burnedCount = 0;
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];
const DD = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414];

function resetBurn() {
  const seed = Math.random() * 1000;
  ign.fill(Infinity); inF.fill(0); tex.fill(0); texMain.fill(0); owner.fill(0); frontier = [];
  pieces.length = 0; freeIds.length = 0; for (let i = 255; i >= 1; i--) freeIds.push(i);
  upload(burnTex, texMain); upload(ownerTex, owner);   // fresh, unburnt sheet on the GPU too
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const f = fbm(i / 15, j / 15, seed);
    const r = Math.min(1, Math.max(0, (f - .25) / .5));
    res[j * GW + i] = (.13 + .5 * r * r + hash2(i, j, seed + 3) * .08) / SPEED;   // organic, uneven spread
  }
}

function igniteUV(u, v, r, age = .5) {
  const ci = u * GW, cj = v * GH, R = Math.ceil(r);
  for (let j = Math.floor(cj - R); j <= cj + R; j++) for (let i = Math.floor(ci - R); i <= ci + R; i++) {
    if (i < 0 || j < 0 || i >= GW || j >= GH) continue;
    const d = Math.hypot(i + .5 - ci, j + .5 - cj); if (d > r) continue;
    const k = j * GW + i, t = now - age * (1 - d / r) - Math.random() * .08;
    if (t < ign[k]) { ign[k] = t; if (!inF[k]) { inF[k] = 1; frontier.push(k); } }
  }
}

function spread() {
  const q = frontier; let w = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const c = q[qi], tc = ign[c], ci = c % GW, cj = (c / GW) | 0; let open = false;
    for (let n = 0; n < 8; n++) {
      const ni = ci + DX[n], nj = cj + DY[n];
      if (ni < 0 || nj < 0 || ni >= GW || nj >= GH) continue;
      const k = nj * GW + ni; if (ign[k] <= now) continue;
      const cand = tc + res[k] * DD[n];
      if (cand <= now) { ign[k] = cand; if (!inF[k]) { inF[k] = 1; q.push(k); } }
      else open = true;
    }
    if (open) q[w++] = c; else inF[c] = 0;
  }
  q.length = w;
}

function updateCells() {
  nb = nc = burnedCount = 0;
  for (let k = 0; k < N; k++) {
    const t = ign[k]; let v = 0;
    if (t <= now) { v = (now - t) / BURN_T; if (v > 1) v = 1; }
    const b = (v * 255) | 0, prev = tex[k], o = owner[k]; tex[k] = b;
    texMain[k] = o ? 255 : b; texPiece[k] = o ? b : 255;   // a piece's cells leave the sheet but keep burning
    if (v >= HOLE) burnedCount++;
    else if (!o && v > .001) { if (v < .42) burning[nb++] = k; else charring[nc++] = k; }
    if (!o && prev < 128 && b >= 128 && Math.random() < (state === 'finale' ? .09 : .012)) spawnFrag(k, state === 'finale');
  }
  upload(burnTex, texMain);
  if (pieces.length) upload(pieceTex, texPiece);
  if (ownerDirty) { upload(ownerTex, owner); ownerDirty = false; }
}

/* paper cut off from the main sheet by fire on all sides breaks away and falls */
let lastIsland = 0;
const label = new Int32Array(N), bfs = new Int32Array(N);
const pieces = [];
function detachIslands() {
  const hole = HOLE * 255;
  label.fill(0);
  const comps = [];
  for (let k0 = 0; k0 < N; k0++) {
    if (label[k0] || owner[k0] || tex[k0] >= hole) continue;
    const id = comps.length + 1; let head = 0, tail = 0;
    bfs[tail++] = k0; label[k0] = id;
    while (head < tail) {
      const c = bfs[head++], ci = c % GW, cj = (c / GW) | 0;
      for (let n = 0; n < 4; n++) {
        const ni = ci + DX[n], nj = cj + DY[n];
        if (ni < 0 || nj < 0 || ni >= GW || nj >= GH) continue;
        const k = nj * GW + ni;
        if (!label[k] && !owner[k] && tex[k] < hole) { label[k] = id; bfs[tail++] = k; }
      }
    }
    comps.push(bfs.slice(0, tail));
  }
  if (comps.length < 2) return;
  let main = 0; comps.forEach((c, i) => { if (c.length > comps[main].length) main = i; });
  comps.forEach((cells, i) => {
    if (i === main || cells.length > N * .12) return;   // big parts stay put; only cut-off scraps break away
    makePiece(cells);
  });
}
function makePiece(cells) {
  const id = freeIds.pop();
  if (!id) { for (const k of cells) ign[k] = Math.min(ign[k], now - BURN_T * .4); return; }   // out of ids: burns away in place
  let i0 = GW, i1 = 0, j0 = GH, j1 = 0;
  for (const k of cells) { const i = k % GW, j = (k / GW) | 0; owner[k] = id; if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }
  ownerDirty = true;
  const rect = [Math.max(0, (i0 - 2) / GW), Math.max(0, (j0 - 2) / GH), Math.min(1, (i1 + 3) / GW), Math.min(1, (j1 + 3) / GH)];
  const center = [(i0 + i1 + 1) / 2 / GW, (j0 + j1 + 1) / 2 / GH];
  const w0 = toWorld((center[0] - .5) * Pw, (center[1] - .5) * Ph, 0);
  const rnd = () => Math.random() - .5;
  pieces.push({ id, cells, rect, center, x: w0[0], y: w0[1], z: w0[2], vx: rnd() * 20, vy: 0, vz: rnd() * 30,
    ax: paperAng[0], ay: paperAng[1], az: paperAng[2], wx: rnd() * 1.8, wy: rnd() * 1.4, wz: rnd() * 1.2,
    size: Math.max((rect[2] - rect[0]) * Pw, (rect[3] - rect[1]) * Ph), life: 0, seed: Math.random() * 100, R: [1, 0, 0, 0, 1, 0, 0, 0, 1] });
}
function releasePiece(p) {
  for (const k of p.cells) { ign[k] = Math.min(ign[k], now - BURN_T * 2); owner[k] = 0; }   // whatever is left is ash now
  ownerDirty = true; freeIds.push(p.id);
}
function stepPieces(dt) {
  const hole = HOLE * 255, check = now - lastPieceCheck > .25;
  if (check) lastPieceCheck = now;
  for (let i = pieces.length - 1; i >= 0; i--) {
    const p = pieces[i]; p.life += dt;
    p.vy += 170 * dt; p.vy *= 1 - 1.3 * dt;                       // falls like paper: gravity against air drag
    p.x += (p.vx + Math.sin(now * 2 + p.seed) * 35) * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.ax += p.wx * dt; p.ay += p.wy * dt; p.az += p.wz * dt;
    rotInto(p.R, p.ax, p.ay, p.az);
    const s = D / (D - p.z), Y = cy + p.y * s;
    const consumed = check && p.cells.every(k => tex[k] >= hole);
    if (consumed || Y - p.size * s > vh + 40 || p.life > 12) { releasePiece(p); pieces.splice(i, 1); continue; }
    if (Math.random() < .3) spawnEmber([p.x + (Math.random() - .5) * p.size * .6, p.y + (Math.random() - .5) * p.size * .6, p.z], (Math.random() - .5) * 30, -(20 + Math.random() * 40), .5 + Math.random() * .8);
  }
}
let lastPieceCheck = 0;

function startFinale() {
  state = 'finale';
  const seed = Math.random() * 100;
  for (let k = 0; k < N; k++) if (ign[k] > now) {
    const i = k % GW, j = (k / GW) | 0;
    ign[k] = Math.min(ign[k], now + .4 + fbm(i / 18, j / 18, seed) * 4.5 + Math.random() * .6);
  }
}

/* ---------- view / projection (shared by GPU and particles) ---------- */
let vw, vh, dpr, Pw, Ph, D, cx, cy, sizeScale;
const R = [1, 0, 0, 0, 1, 0, 0, 0, 1]; // row-major
const T = [0, 0, 0];
const view = { rx: 0, ry: 0, tx: 0, ty: 0, flutter: .2 };
const gust = { u: .5, v: .5, k: 0, px: 0, py: 0 };

function layout() {
  vw = host.clientWidth; vh = host.clientHeight; dpr = Math.min(2, devicePixelRatio || 1);
  Ph = vh * PH; Pw = Ph * ASPECT;
  if (Pw > vw * PW) { Pw = vw * PW; Ph = Pw / ASPECT; }
  D = Math.max(1000, Math.max(vw, vh) * 1.4);
  cx = vw / 2; cy = vh / 2; sizeScale = Pw / 420;
  for (const c of [glc, fxc]) { c.width = Math.round(vw * dpr); c.height = Math.round(vh * dpr); }
  fx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const paperAng = [0, 0, 0];
function setRotation(rx, ry, rz) { paperAng[0] = rx; paperAng[1] = ry; paperAng[2] = rz; rotInto(R, rx, ry, rz); }
function rotInto(out, rx, ry, rz) {
  const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry), e = Math.cos(rz), f = Math.sin(rz);
  // R = Ry * Rx * Rz
  const Rx = [1, 0, 0, 0, a, -b, 0, b, a], Ry = [c, 0, d, 0, 1, 0, -d, 0, c], Rz = [e, -f, 0, f, e, 0, 0, 0, 1];
  const mul = (A, B) => { const o = []; for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++)
    o.push(A[r * 3] * B[k] + A[r * 3 + 1] * B[3 + k] + A[r * 3 + 2] * B[6 + k]); return o; };
  const M = mul(mul(Ry, Rx), Rz); for (let i = 0; i < 9; i++) out[i] = M[i];
}
function toWorld(x, y, z) {
  return [R[0] * x + R[1] * y + R[2] * z + T[0], R[3] * x + R[4] * y + R[5] * z + T[1], R[6] * x + R[7] * y + R[8] * z + T[2]];
}
function cellWorld(k) {
  const i = k % GW + Math.random(), j = ((k / GW) | 0) + Math.random();
  return toWorld((i / GW - .5) * Pw, (j / GH - .5) * Ph, 2);
}
// screen point -> paper uv (ray / plane intersection, inverse of the shader projection)
function pick(sx, sy) {
  const a = (sx - cx) / D, b = (sy - cy) / D;
  const n0 = R[2], n1 = R[5], n2 = R[8];
  const Tn = T[0] * n0 + T[1] * n1 + T[2] * n2;
  const z = (Tn - (a * D * n0 + b * D * n1)) / (-a * n0 - b * n1 + n2);
  const qx = a * (D - z) - T[0], qy = b * (D - z) - T[1], qz = z - T[2];
  const lx = R[0] * qx + R[3] * qy + R[6] * qz, ly = R[1] * qx + R[4] * qy + R[7] * qz;
  return { u: lx / Pw + .5, v: ly / Ph + .5, w: toWorld(lx, ly, 2) };
}
function uvWorld(u, v) { return toWorld((u - .5) * Pw, (v - .5) * Ph, 2); }
function inSheet(uv) { return uv.u > 0 && uv.u < 1 && uv.v > 0 && uv.v < 1; }
function onPaper(uv) {
  if (uv.u < .01 || uv.u > .99 || uv.v < .01 || uv.v > .99) return false;
  const k = Math.min(GH - 1, uv.v * GH | 0) * GW + Math.min(GW - 1, uv.u * GW | 0);
  return tex[k] < HOLE * 255 && !owner[k];
}

/* ---------- particles ---------- */
function sprite(stops, size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, size, size); return c;
}
const SP = {
  core:   sprite([[0, 'rgba(255,251,235,1)'], [.25, 'rgba(255,222,130,.9)'], [.6, 'rgba(255,140,30,.3)'], [1, 'rgba(255,90,0,0)']]),
  orange: sprite([[0, 'rgba(255,186,80,.85)'], [.4, 'rgba(255,105,20,.45)'], [1, 'rgba(200,40,0,0)']]),
  red:    sprite([[0, 'rgba(215,65,18,.55)'], [.5, 'rgba(145,25,5,.22)'], [1, 'rgba(80,10,0,0)']]),
  smoke:  sprite([[0, 'rgba(78,72,68,.5)'], [.5, 'rgba(60,56,53,.22)'], [1, 'rgba(45,42,40,0)']], 128),
  glow:   sprite([[0, 'rgba(255,140,55,.55)'], [.35, 'rgba(255,100,30,.16)'], [1, 'rgba(255,80,20,0)']], 256),
};
const smokes = [], embers = [], frags = [];
const acc = { smoke: 0, ember: 0 };

function spawnEmber(w, vx, vy, max) {
  if (embers.length > 380) return;
  embers.push({ x: w[0], y: w[1], z: w[2], vx, vy, life: 0, max, size: (1 + Math.random() * 1.6) * sizeScale, seed: Math.random() * 100 });
}
function spawnSmoke(w) {
  if (smokes.length > 140) return;
  smokes.push({ x: w[0], y: w[1] - 6, z: w[2], vx: (Math.random() - .5) * 10, vy: -(14 + Math.random() * 22),
    life: 0, max: 3 + Math.random() * 3, size: (16 + Math.random() * 14) * sizeScale, seed: Math.random() * 100 });
}
function spawnFrag(k, big) {
  if (frags.length > 900) return;
  const w = cellWorld(k), r0 = Math.random();
  const kind = big ? (r0 < .42 ? 0 : r0 < .74 ? 1 : 2) : (r0 < .78 ? 0 : 1);
  const n = 5 + (Math.random() * 3 | 0), r = (big ? 2.4 + Math.random() * 6.5 : 1.2 + Math.random() * 2.6) * sizeScale;
  const pts = []; for (let i = 0; i < n; i++) { const a = i / n * 6.283 + Math.random() * .6, rr = r * (.45 + Math.random() * .7); pts.push(Math.cos(a) * rr, Math.sin(a) * rr); }
  frags.push({ x: w[0], y: w[1], z: w[2], vx: (Math.random() - .5) * 30,
    vy: -(18 + Math.random() * 50) * (big ? 1.4 : .7),
    vz: big ? (Math.random() < .35 ? 140 + Math.random() * 480 : -(40 + Math.random() * 380)) : (Math.random() - .5) * 60,
    rot: Math.random() * 6.28, vr: (Math.random() - .5) * 4, flip: Math.random() * 6.28, vf: 1 + Math.random() * 4,
    life: 0, max: big ? 3.5 + Math.random() * 3.5 : 2.5 + Math.random() * 2.5, kind, heat: kind ? 1 : .35, pts, seed: Math.random() * 100 });
}

function burst(w) {
  for (let i = 0; i < 8; i++) { const a = Math.random() * 6.28, s = 30 + Math.random() * 90;
    spawnEmber(w, Math.cos(a) * s, Math.sin(a) * s - 40, .5 + Math.random() * .9); }
}

function proj(x, y, z) { const s = D / (D - z); return [cx + x * s, cy + y * s, s]; }

let glowI = 0, glowX = 0, glowY = 0;
function stepParticles(dt) {
  // emit from the live fire
  if (nb) {
    acc.ember += Math.min(30, nb * .015) * dt;
    while (acc.ember >= 1) { acc.ember--; spawnEmber(cellWorld(burning[Math.random() * nb | 0]), (Math.random() - .5) * 30, -(40 + Math.random() * 60), 1 + Math.random() * 1.8); }
  } else acc.ember = 0;
  if (nb + nc) {
    acc.smoke += Math.min(16, (nb + nc) * .006) * dt;
    while (acc.smoke >= 1) { acc.smoke--; const k = nc && Math.random() < .6 ? charring[Math.random() * nc | 0] : burning[Math.random() * Math.max(1, nb) | 0]; spawnSmoke(cellWorld(k)); }
  }

  // warm light cast by the fire
  let gx = 0, gy = 0;
  if (nb) { for (let i = 0; i < 40; i++) { const w = cellWorld(burning[Math.random() * nb | 0]); gx += w[0]; gy += w[1]; } gx /= 40; gy /= 40; }
  const target = Math.min(1, nb / 1400);
  glowI += (target - glowI) * (1 - Math.exp(-dt * 2));
  if (nb) { glowX += (gx - glowX) * (1 - Math.exp(-dt * 3)); glowY += (gy - glowY) * (1 - Math.exp(-dt * 3)); }

  fx.clearRect(0, 0, vw, vh);
  if (glowI > .01) {
    const [X, Y] = proj(glowX, glowY, 0), r = Math.max(vw, vh) * .55;
    fx.globalCompositeOperation = 'lighter'; fx.globalAlpha = glowI * .55;
    fx.drawImage(SP.glow, X - r, Y - r, r * 2, r * 2);
  }

  // smoke
  fx.globalCompositeOperation = 'source-over';
  for (let i = smokes.length - 1; i >= 0; i--) {
    const p = smokes[i]; p.life += dt; if (p.life > p.max) { smokes.splice(i, 1); continue; }
    const f = p.life / p.max;
    p.vx += Math.sin(now * .7 + p.seed) * 6 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    const [X, Y, s] = proj(p.x, p.y, p.z), r = p.size * (1 + f * 2.6) * s;
    fx.globalAlpha = Math.sin(Math.PI * f) * .2;
    fx.drawImage(SP.smoke, X - r, Y - r, r * 2, r * 2);
  }

  // paper fragments and ash
  for (let i = frags.length - 1; i >= 0; i--) {
    const p = frags[i]; p.life += dt;
    const f = p.life / p.max;
    p.vy -= 12 * dt; p.vx += Math.sin(now * 1.3 + p.seed) * 14 * dt;
    p.vx *= .995; p.vy *= .995;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.rot += p.vr * dt; p.flip += p.vf * dt; p.heat = Math.max(0, p.heat - dt * .35);
    if (f >= 1 || p.z > D * .85) { frags.splice(i, 1); continue; }
    const [X, Y, s] = proj(p.x, p.y, p.z);
    if (X < -80 || X > vw + 80 || Y < -80) { frags.splice(i, 1); continue; }
    const depthFade = p.z < 0 ? Math.max(0, 1 + p.z / 700) : 1;
    const nearFade = p.z > 0 ? Math.max(0, 1 - p.z / (D * .85)) : 1;
    let alpha = Math.min(1, p.life * 6) * (f > .55 ? 1 - (f - .55) / .45 : 1) * depthFade * Math.sqrt(nearFade);
    if (alpha <= 0) continue;
    const h = p.heat;
    let r, g, b;
    if (p.kind === 0) { r = 30 + h * 60; g = 25 + h * 14; b = 22; }
    else if (p.kind === 1) { r = 40 + h * 110; g = 24 + h * 18; b = 18 + h * 4; }
    else { r = 50 + h * 175; g = 30 + h * 80; b = 20 + h * 10; }
    fx.save(); fx.translate(X, Y); fx.rotate(p.rot); fx.scale(s * (.25 + .75 * Math.abs(Math.cos(p.flip))), s);
    fx.beginPath(); fx.moveTo(p.pts[0], p.pts[1]);
    for (let k = 2; k < p.pts.length; k += 2) fx.lineTo(p.pts[k], p.pts[k + 1]);
    fx.closePath();
    fx.globalCompositeOperation = 'source-over'; fx.globalAlpha = alpha;
    fx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`; fx.fill();
    if (p.kind && h > .05) {
      fx.globalCompositeOperation = 'lighter'; fx.lineWidth = 1.3 / s;
      fx.strokeStyle = `rgba(255,${120 + h * 110 | 0},${40 + h * 40 | 0},${h * alpha})`; fx.stroke();
    }
    fx.restore();
  }

  // embers, additive
  fx.globalCompositeOperation = 'lighter';
  for (let i = embers.length - 1; i >= 0; i--) {
    const p = embers[i]; p.life += dt; if (p.life > p.max) { embers.splice(i, 1); continue; }
    const f = p.life / p.max;
    p.vy -= 25 * dt; p.vx += Math.sin(now * 3 + p.seed) * 40 * dt; p.vx *= .98; p.vy *= .985;
    p.x += p.vx * dt; p.y += p.vy * dt;
    const [X, Y, s] = proj(p.x, p.y, p.z), r = p.size * s * 3;
    fx.globalAlpha = (1 - f) * (.6 + .4 * Math.sin(now * 25 + p.seed));
    fx.drawImage(f < .5 ? SP.core : SP.orange, X - r, Y - r, r * 2, r * 2);
  }

  fx.globalAlpha = 1; fx.globalCompositeOperation = 'source-over';
}

/* ---------- pointer ---------- */
const ptr = { x: 0, y: 0, nx: 0, ny: 0, inside: false, down: false, type: 'mouse', last: null };
function updatePtr(e) {
  ptr.x = e.clientX; ptr.y = e.clientY; ptr.type = e.pointerType;
  ptr.nx = ptr.x / vw * 2 - 1; ptr.ny = ptr.y / vh * 2 - 1;
  const uv = pick(ptr.x, ptr.y);
  ptr.inside = onPaper(uv);
  return uv;
}
function canBurn() { return state === 'ready' || state === 'burning' || state === 'finale'; }

glc.addEventListener('pointerdown', e => {
  const uv = updatePtr(e);
  if (!canBurn()) return;
  ptr.down = true; ptr.downAt = now; glc.setPointerCapture(e.pointerId);
  if (onPaper(uv)) {
    igniteUV(uv.u, uv.v, 7, 1.4); burst(uv.w); ptr.last = uv;
    if (state === 'ready') { state = 'burning'; hintEl.style.opacity = 0; }
  } else ptr.last = inSheet(uv) ? uv : null;
});
glc.addEventListener('pointermove', e => {
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  for (const ev of (evs.length ? evs : [e])) {
    const uv = updatePtr(ev);
    if (!ptr.down || !canBurn()) continue;
    const ok = onPaper(uv), inside = inSheet(uv);
    if (inside && ptr.last) {   // drag the fire along the whole path, even across holes
      const du = uv.u - ptr.last.u, dv = uv.v - ptr.last.v;
      const steps = Math.max(1, Math.ceil(Math.hypot(du * GW, dv * GH) / .7));
      for (let s = 1; s <= steps; s++) {
        const su = ptr.last.u + du * s / steps, sv = ptr.last.v + dv * s / steps;
        igniteUV(su, sv, 5.5, 1);
      }
      for (let s = 0; s < Math.min(2, steps); s++)
        spawnEmber(uv.w, (Math.random() - .5) * 70 - du * 900, -(20 + Math.random() * 70) - dv * 900, .5 + Math.random() * 1.1);
    } else if (ok) { igniteUV(uv.u, uv.v, 6, 1.2); burst(uv.w); }
    if (ok && state === 'ready') { state = 'burning'; hintEl.style.opacity = 0; }
    ptr.last = inside ? uv : null;
  }
});
const up = () => { ptr.down = false; ptr.last = null; };
glc.addEventListener('pointerup', up); glc.addEventListener('pointercancel', up);
glc.addEventListener('pointerleave', () => { if (!ptr.down) ptr.inside = false; });

/* ---------- lifecycle ---------- */
let state = 'loading', now = performance.now() / 1000, last = now, appear = 0, goneAt = 0, lastBlur = -1;

function begin() {
  resetBurn(); appear = 0; state = 'ready'; frags.length = smokes.length = embers.length = 0;
  endEl.classList.remove('on'); endEl.style.opacity = 0;
  hintEl.textContent = isTouch ? 'Touch the page to set it alight. Drag to spread the fire.'
                               : 'Click the page to set it alight. Hold and drag to spread the fire.';
  setTimeout(() => { if (state === 'ready') hintEl.style.opacity = 1; }, 1600);
}
(document.getElementById('again') || document.createElement('button')).addEventListener('click', begin);

function frame(ms) {
  now = ms / 1000; const dt = Math.min(.05, now - last); last = now;
  const k = 1 - Math.exp(-dt * 3.5);

  // restrained tilt / parallax toward the pointer, idle drift on touch
  const follow = !isTouch || ptr.down;
  view.rx += ((follow ? -ptr.ny * .09 : Math.sin(now * .3) * .03) - view.rx) * k;
  view.ry += ((follow ? ptr.nx * .12 : Math.sin(now * .23) * .04) - view.ry) * k;
  view.tx += ((follow ? -ptr.nx * 10 : 0) - view.tx) * k;
  view.ty += ((follow ? -ptr.ny * 8 : 0) - view.ty) * k;
  // air from the moving pointer: strength follows speed, then settles
  const spd = Math.hypot(ptr.x - gust.px, ptr.y - gust.py) / Math.max(dt, .001);
  gust.px = ptr.x; gust.py = ptr.y;
  const gk = Math.min(1, spd / 1100);
  gust.k += (Math.max(gust.k * .96, gk) - gust.k) * (1 - Math.exp(-dt * 6));
  gust.k *= Math.exp(-dt * .8);
  const gp = pick(ptr.x, ptr.y);
  gust.u += (gp.u - gust.u) * (1 - Math.exp(-dt * 5)); gust.v += (gp.v - gust.v) * (1 - Math.exp(-dt * 5));
  view.flutter += ((ptr.inside ? 1 : .25) + (state === 'finale' ? 1.5 : 0) - view.flutter) * (1 - Math.exp(-dt * 1.5));
  if (state !== 'loading') appear = Math.min(1, appear + dt / 2.6);
  const ap = 1 - Math.pow(1 - appear, 3);
  const blur = state === 'loading' ? 0 : (1 - ap) * 18;
  if (blur !== lastBlur) { glc.style.filter = blur > .05 ? `blur(${blur.toFixed(2)}px)` : 'none'; lastBlur = blur > .05 ? blur : 0; }

  setRotation(.16 + view.rx, view.ry, -.025);
  T[0] = view.tx; T[1] = view.ty + Math.sin(now * .8) * 4; T[2] = Math.sin(now * .6) * 6 + (1 - ap) * D * .55;

  // holding still keeps feeding the fire like a match held to the page
  if (ptr.down && ptr.last && canBurn()) {
    igniteUV(ptr.last.u, ptr.last.v, 5 + Math.min(5, (now - ptr.downAt) * 1.5), .8);
    if (Math.random() < .3) spawnEmber(uvWorld(ptr.last.u, ptr.last.v), (Math.random() - .5) * 50, -(40 + Math.random() * 60), .6 + Math.random());
  }
  if (state === 'burning' || state === 'finale' || state === 'gone') {
    spread(); updateCells();
    if (state === 'burning' && now - lastIsland > .25) { lastIsland = now; detachIslands(); }
    stepPieces(dt);
    if (state === 'burning' && burnedCount / N > FINALE_AT) startFinale();
    if (state === 'finale' && burnedCount >= N) { state = 'gone'; goneAt = now; }
  }
  if (state === 'gone' && now - goneAt > 3 && (frags.length < 25 || now - goneAt > 7)) {
    state = 'end'; endEl.style.opacity = 1; endEl.classList.add('on');
  }

  // GPU draw
  gl.viewport(0, 0, glc.width, glc.height);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  if (state !== 'loading' && state !== 'end') {
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniformMatrix3fv(U.uR, true, R);
    gl.uniform3fv(U.uT, T); gl.uniform2f(U.uSize, Pw, Ph); gl.uniform2f(U.uView, vw, vh);
    gl.uniform1f(U.uD, D); gl.uniform1f(U.uTime, now); gl.uniform1f(U.uFlutter, view.flutter); gl.uniform3f(U.uGust, gust.u, gust.v, gust.k);
    gl.uniform1f(U.uAppear, Math.min(1, appear * 3)); gl.uniform1f(U.uCurl, state === 'finale' ? 1.6 : 1);
    gl.uniform4f(U.uRect, 0, 0, 1, 1); gl.uniform2f(U.uCenter, .5, .5); gl.uniform1f(U.uPiece, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, burnTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, ownerTex);
    gl.uniform1f(U.uMode, 1); gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
    gl.uniform1f(U.uMode, 0); gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
    if (pieces.length) {
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pieceTex);
      gl.uniform3f(U.uGust, 0, 0, 0); gl.uniform1f(U.uFlutter, 1.6); gl.uniform1f(U.uCurl, 1.3);
      for (const p of pieces) {
        gl.uniformMatrix3fv(U.uR, true, p.R); gl.uniform3f(U.uT, p.x, p.y, p.z);
        gl.uniform4f(U.uRect, p.rect[0], p.rect[1], p.rect[2], p.rect[3]); gl.uniform2f(U.uCenter, p.center[0], p.center[1]);
        gl.uniform1f(U.uPiece, p.id);
        gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
      }
    }
  }
  stepParticles(dt);
  requestAnimationFrame(frame);
}

// film grain for the background surface
(() => { const c = document.createElement('canvas'); c.width = c.height = 160; const x = c.getContext('2d');
  const im = x.createImageData(160, 160); for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
  x.putImageData(im, 0, 0); const g = document.getElementById('grain'); if (g) g.style.backgroundImage = `url(${c.toDataURL()})`; })();

layout();
addEventListener('resize', layout);
requestAnimationFrame(frame);

const fontReady = Promise.race([
  Promise.all([document.fonts.load('500 46px Caveat'), document.fonts.load('600 46px Caveat'), document.fonts.load('italic 17px "Cormorant Garamond"')]),
  new Promise(r => setTimeout(r, 3000)),
]);
fontReady.then(() => {
  const paper = makePaper();
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, paperTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paper);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  ready = true;
  if (!embed || wantBegin) begin();
});

window.__burn = { get state() { return state; }, get burnt() { return burnedCount / N; } }; // for testing

// script control for embedded use (page 2 drives the burn from its own timeline)
let ready = false, wantBegin = false;
window.Burn = {
  paras: PARAS,
  begin() { if (ready) begin(); else wantBegin = true; },
  igniteUV(u, v, r = 4, age = .8) {
    if (!canBurn()) return;
    igniteUV(u, v, r, age);
    if (state === 'ready') state = 'burning';
  },
  project(u, v) {   // paper uv -> host px
    const w = toWorld((u - .5) * Pw, (v - .5) * Ph, 0), q = proj(w[0], w[1], w[2]);
    return { x: q[0], y: q[1] };
  },
  air(x, y) { ptr.x = x; ptr.y = y; },   // moves the air ripple without tilting the sheet
  get state() { return state; },
};
})();
