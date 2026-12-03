// Background generator: one WebGL fragment shader with ten modes, driven by a small settings object.
// Shared by the Backgrounds page, the home tile (?embed) and the exported embed code, so all three draw
// exactly the same picture. Animation runs on a loop phase (0 to 2π), which makes every loop seamless.
(function(){
const FRAG = `
precision highp float;
varying vec2 vUv;
uniform vec2 uRes;
uniform float uPhase, uSeed, uScale, uWarp, uSoft, uGrain, uDetail, uAmt, uGrainSize, uAngle;
uniform int uMode, uAnim;
uniform vec3 uC0, uC1, uC2, uC3, uC4, uC5;   // palette stops in OKLab
uniform int uN;                               // stops in use: 2 to 6
vec3 permute(vec3 x){ return mod(((x * 34.) + 1.) * x, 289.); }
float snoise(vec2 v){
  const vec4 C = vec4(.211324865405187, .366025403784439, -.577350269189626, .024390243902439);
  vec2 i = floor(v + dot(v, C.yy)); vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1., 0.) : vec2(0., 1.);
  vec4 x12 = x0.xyxy + C.xxzz; x12.xy -= i1; i = mod(i, 289.);
  vec3 p = permute(permute(i.y + vec3(0., i1.y, 1.)) + i.x + vec3(0., i1.x, 1.));
  vec3 m = max(.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.); m = m * m; m = m * m;
  vec3 x = 2. * fract(p * C.www) - 1.; vec3 h = abs(x) - .5; vec3 ox = floor(x + .5); vec3 a0 = x - ox;
  m *= 1.79284291400159 - .85373472095314 * (a0 * a0 + h * h);
  vec3 g; g.x = a0.x * x0.x + h.x * x0.y; g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130. * dot(m, g);
}
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * snoise(p); p = p * 2.02 + vec2(1.7, 9.2); a *= .5; } return s; }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 lab2rgb(vec3 c){
  float l = c.x + .3963377774 * c.y + .2158037573 * c.z, m = c.x - .1055613458 * c.y - .0638541728 * c.z, s = c.x - .0894841775 * c.y - 1.291485548 * c.z;
  vec3 lin = vec3(4.0767416621 * l*l*l - 3.3077115913 * m*m*m + .2309699292 * s*s*s, -1.2684380046 * l*l*l + 2.6097574011 * m*m*m - .3413193965 * s*s*s, -.0041960863 * l*l*l - .7034186147 * m*m*m + 1.707614701 * s*s*s);
  lin = clamp(lin, 0., 1.);
  return mix(lin * 12.92, 1.055 * pow(lin, vec3(1. / 2.4)) - .055, step(.0031308, lin));
}
// perceptual ramp: stops are mixed in OKLab, so the middle of blue-to-peach stays vivid instead of going grey
vec3 rampLab(float t){
  t = clamp(t, 0., 1.) * float(uN - 1);
  if (t < 1.) return mix(uC0, uC1, t);
  if (t < 2.) return mix(uC1, uC2, t - 1.);
  if (t < 3. || uN < 5) return mix(uC2, uC3, clamp(t - 2., 0., 1.));
  if (t < 4. || uN < 6) return mix(uC3, uC4, clamp(t - 3., 0., 1.));
  return mix(uC4, uC5, t - 4.);
}
vec3 ramp(float t){ return lab2rgb(rampLab(t)); }
float GN;   // this pixel's grain, set at the start of main
// gradient map with grain in the field: the noise nudges t before the colour lookup, so grain shifts hue
// along the gradient (blue flecks in the peach and back), the way a gradient-mapped grain texture does
vec3 gmap(float t){ return ramp(t + GN * uGrain * .17); }
float bayer2(vec2 a){ a = floor(a); return fract(a.x / 2. + a.y * a.y * .75); }
float bayer8(vec2 a){ return (bayer2(.25 * a) * .25 + bayer2(.5 * a)) * .25 + bayer2(a); }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
// two smooth noise layers only: fine detail makes the metal look crumpled rather than liquid
float blobH(vec2 q, vec2 flow){ return (snoise(q * 1.1 + uSeed * 3.1 + flow) * .5 + snoise(q * 2.1 + uSeed * 1.7 + flow * 1.3) * .2) * .35 + .4 - sqrt(dot(q, q) + .03) * (1.15 - uWarp * .3); }   // a rounded falloff: length() has a sharp tip at the centre
void main(){
  vec2 fc = gl_FragCoord.xy + uSeed * 17.;
  if (uGrainSize > 1.){                                // coarser grain: soft cells of uGrainSize pixels
    vec2 q = fc / uGrainSize, i = floor(q), f = fract(q); f = f * f * (3. - 2. * f);
    GN = (mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y) - .5) * 1.6;
  } else GN = (hash(fc) + .3 * hash(fc + vec2(1., 0.)) + .3 * hash(fc + vec2(0., 1.))) / 1.6 - .5;
  vec3 K0 = lab2rgb(uC0), K1 = lab2rgb(uC1), K2 = lab2rgb(uC2), K3 = lab2rgb(uC3);
  float asp = uRes.x / uRes.y;
  vec2 pw = (vUv - .5) * vec2(asp, 1.);             // centred, aspect-correct
  if (uAngle != 0.) pw = rot(-uAngle) * pw;          // core generators rotate their own field: no zoom, grain stays per pixel
  vec2 L = vec2(cos(uPhase), sin(uPhase));           // goes once round a circle per loop
  vec2 seedO = vec2(uSeed * 13.7, uSeed * 7.31);
  vec2 flow = vec2(0.);
  // animation types: all periodic in the phase, so the last frame meets the first
  if (uAnim == 0) flow = L * .55 * uAmt;                                      // drift
  else if (uAnim == 1) pw *= 1. + .07 * uAmt * sin(uPhase);                    // breathe
  else if (uAnim == 2) pw = rot(.45 * uAmt * sin(uPhase) * (1. - length(pw))) * pw;  // swirl
  else flow = L * 1.3 * uAmt;                                                  // flow (shapes move inside)
  vec2 p = pw * uScale + seedO;
  vec3 col;
  if (uMode == 0){            // mesh gradient
    vec2 q = pw + uWarp * .35 * vec2(fbm(p * .7 + flow), fbm(p * .7 + 5.2 + flow));
    vec3 acc = vec3(0.); float wsum = 0.;
    for (int i = 0; i < 4; i++){
      float fi = float(i);
      vec2 base = vec2(hash(vec2(fi, uSeed)) - .5, hash(vec2(uSeed, fi + 3.)) - .5) * vec2(asp, 1.) * 1.1;
      base += .18 * uAmt * vec2(cos(uPhase + fi * 1.9), sin(uPhase * (uAnim == 0 ? 1. : 0.) + fi * 2.3));
      float d = length(q - base);
      float w = pow(1. / (d * d + .04), 1. + uSoft * 1.6);
      vec3 c = i == 0 ? uC0 : i == 1 ? uC1 : i == 2 ? uC2 : uC3;
      acc += c * w; wsum += w;
    }
    col = lab2rgb(acc / wsum + vec3(GN * uGrain * .03, 0., 0.));
  } else if (uMode == 1){     // grain gradient
    vec2 dir = rot(uSeed * 6.283) * vec2(1., 0.);
    float t = dot(pw, dir) / (asp * .5 + .5) + .5 + fbm(p * .6 + flow) * uWarp * .25;
    col = gmap(t);
  } else if (uMode == 2){     // aurora
    col = K3;
    for (int k = 0; k < 3; k++){
      float fk = float(k);
      float y = pw.y - (fk * .16 - .12) - .28 * fbm(vec2(pw.x * uScale * .55 + fk * 3.1, fk) + flow);
      float band = exp(-y * y * 38. / (1. + uSoft * 4.)) * (.65 + .35 * snoise(vec2(pw.x * uScale * .7 + fk, fk * 4.) + flow * 1.5));
      vec3 c = k == 0 ? K0 : k == 1 ? K1 : K2;
      col += c * band * .62;
    }
  } else if (uMode == 3){     // silk waves
    float w = fbm(p * .35 + flow) * uWarp * 1.6;
    float v = sin(pw.x * uScale * 2.6 + pw.y * 1.6 + w) * .5 + .5;
    float v2 = sin(pw.x * uScale * 1.3 - pw.y * 2.4 + w * 1.3 + 1.) * .5 + .5;
    col = gmap(mix(v, v2, .45));
    col += pow(max(v, v2), 8. - uSoft * 5.) * .18;
  } else if (uMode == 4){     // contours
    float h = fbm(p * .55 + flow * .6) * .5 + .5;
    float f = fract(h * (6. + uDetail * 22.));
    float e = .025 + .05 * uSoft;
    float line = 1. - smoothstep(0., e, f) * smoothstep(0., e, 1. - f);
    col = mix(mix(K3, gmap(h), .16), mix(K0, K1, h), line);
  } else if (uMode == 5){     // halftone
    float cells = 14. + uDetail * 46.;
    vec2 g = pw * cells; vec2 id = floor(g); vec2 f = fract(g) - .5;
    float field = clamp(fbm(id / cells * uScale * .9 + seedO + flow) * .6 + .5 + (pw.y * .5) * uWarp, 0., 1.);
    float r = field * .5;
    float dotm = 1. - smoothstep(r - .03 - uSoft * .12, r, length(f));
    col = mix(K3, gmap(field), dotm);
  } else if (uMode == 6){     // blobs
    float h = fbm(p * .8 + flow) * .5 + .5 + uWarp * .1 * snoise(p * 2.);
    float e = .02 + uSoft * .16;
    float m = smoothstep(.5 - e, .5 + e, h);
    col = mix(mix(K3, K2, vUv.y * .6), mix(K0, K1, h), m);
  } else if (uMode == 7){     // glass ring: an iridescent ring with chromatic edges, turning on the loop
    vec2 q = pw + uWarp * .012 * vec2(snoise(p * 1.5 + flow), snoise(p * 1.5 + 7. + flow));
    float r = length(q), a = atan(q.y, q.x) + uPhase;
    float R = .26 + .06 * uScale, w = .07 + .05 * uSoft;
    vec3 c = vec3(0.);
    for (int ch = 0; ch < 3; ch++){
      float off = (float(ch) - 1.) * (.006 + .01 * uDetail);
      float prof = exp(-pow((r + off - R) / w, 2.));
      float sheen = .5 + .5 * sin(a * 2. + r * 18. + fbm(vec2(cos(a), sin(a)) * 1.2 + r * 3. + seedO) * 1.4);
      vec3 rc = gmap(.5 + .5 * sin(a + r * 9. + sheen * 1.5));   // periodic, so the colour never jumps
      c[ch] = (ch == 0 ? rc.r : ch == 1 ? rc.g : rc.b) * prof * (.45 + .45 * sheen);
    }
    float glow = exp(-pow((r - R) / (w * 3.), 2.)) * .18;
    col = K3 * (1. - smoothstep(R - w * 2., R - w * .5, r) * .6) + c + glow * K1;
  } else if (uMode == 8){     // dither: a soft field quantised through an 8x8 ordered pattern
    float px = 2. + floor(uDetail * 6.);
    vec2 cell = floor(gl_FragCoord.xy / px);
    float field = fbm(p * .6 + flow) * .55 + .5 - length(pw) * .35 * uWarp;
    float th = bayer8(cell);
    col = field + (uSoft - .5) * .3 > th ? K0 : K3;
  } else if (uMode == 10){    // light streaks: lanes of light sliding past; whole-number speeds keep the loop seamless
    vec2 q = rot(uSeed * .7 - .35) * pw;
    float rows = 16. + uDetail * 40.;
    float row = floor(q.y * rows), fy = fract(q.y * rows) - .5;
    float h = hash(vec2(row, uSeed)), h2 = hash(vec2(uSeed, row + 7.));
    float speed = 1. + floor(h * 3.);
    float x = fract(q.x * .3 + h * 7. - uPhase / 6.2832 * speed * step(.001, uAmt));
    float streak = smoothstep(0., .62, x) * (1. - smoothstep(.62, .64 + .3 * uSoft, x));
    float prof = exp(-fy * fy * 30. / (1. + uSoft * 3.));
    float lit = step(.62 - uWarp * .35, h2);
    col = mix(K3, K2, .25 - pw.y * .2) + gmap(h) * streak * prof * lit * 1.15;
  } else if (uMode == 11){    // chrome blob: a liquid-metal shape lit by a striped studio reflection
    vec2 flow2 = flow * .6;
    float hc = blobH(pw, flow2), e = .003;
    float dx = blobH(pw + vec2(e, 0.), flow2) - blobH(pw - vec2(e, 0.), flow2);
    float dy = blobH(pw + vec2(0., e), flow2) - blobH(pw - vec2(0., e), flow2);
    // surface normal from the slope, bent outwards near the edge so the shape reads as rounded
    vec2 grad = vec2(dx, dy) / (2. * e);
    float edge = 1. - smoothstep(0., .14, hc);
    // outward is downhill; dividing by (slope + .6) instead of normalising keeps flat spots smooth, with no pinch points
    vec3 n = normalize(vec3(-grad * .45 - grad / (length(grad) + .6) * edge * 1.6, 1.));
    float env = .5 + .5 * sin(n.x * 5. + n.y * 2.5 + uSeed);
    vec3 chrome = gmap(1. - env) * (.55 + .45 * n.z) + pow(max(0., dot(n, normalize(vec3(-.4, .6, .7)))), 30. - uSoft * 20.) * .9;
    float m = smoothstep(0., .015 + uSoft * .03, hc);
    vec3 bg = mix(K3, K2, .2 + (1. - length(pw)) * .15);
    col = mix(bg, chrome, m) + (1. - m) * exp(-max(0., -hc) * 14.) * .08 * K1;
  } else if (uMode == 12){    // particle field: two depths of soft dots drifting on small circles and twinkling
    col = mix(K3, K2, .18 + vUv.y * .15);
    for (int layer = 0; layer < 2; layer++){
      float fl = float(layer);
      float cells = (10. + uDetail * 30.) * (1. + fl);
      vec2 g = pw * cells + seedO, id = floor(g);
      for (int oy = -1; oy <= 1; oy++) for (int ox = -1; ox <= 1; ox++){
        vec2 cid = id + vec2(float(ox), float(oy));
        float h = hash(cid + fl * 31.), h2 = hash(cid.yx + 5.);
        vec2 c = cid + .5 + (vec2(h, h2) - .5) * .8 + .25 * uAmt * vec2(cos(uPhase + h * 6.28), sin(uPhase + h2 * 6.28));
        float d = length(g - c), r = (.06 + .14 * h * h) * (1.2 - fl * .4) * (.6 + uSoft);
        float tw = .55 + .45 * sin(uPhase * (1. + floor(h2 * 3.)) + h * 6.28);
        col += gmap(h2) * (1. - smoothstep(r * .3, r, d)) * tw * (.9 - fl * .35) * step(.35 - uWarp * .25, h);
      }
    }
  } else if (uMode == 14){    // light field: a dark base and a broad, slow colour field; the Light pass does the rest
    vec2 q = p * .55;
    q += vec2(fbm(q + flow * .6), fbm(q.yx - flow * .6 + 3.1)) * uWarp;   // warp swirls the field
    float f = fbm(q * .8 + 7.) * .5 + .5 + snoise(q * 4.3 + 2.) * uDetail * .12;   // detail: finer folds in the field
    col = ramp(clamp(f * (.3 + .6 * uSoft) + GN * uGrain * .17, 0., 1.));  // softness lets brighter colours in
  } else if (uMode == 13){    // gradient map with a glow: the soft-header structure, for any palette
    // base: the other stops as a sweep (dark end to light end, through their OKLab blend, which gives
    // the lilac haze between blue and white); glow: the palette's middle stop, laid over as a soft sun.
    // Grain goes into both fields before the colours are looked up, so it shifts hue rather than greying.
    vec2 dir = rot(uSeed * 6.283) * vec2(1., 0.);
    float sweep = dot(pw, dir) / (asp * .5 + .5);
    float t = clamp(.72 - sweep * 1.09 + pw.y * .2 + fbm(p * .45 + flow) * uWarp * .12 + GN * uGrain * .17, 0., 1.);
    vec3 a = uC0, b = uC1, c = uN < 5 ? uC3 : uC3, d = uN < 5 ? uC3 : uC4;
    float k = t * 3.;
    vec3 base = k < 1. ? mix(a, b, k) : k < 2. ? mix(b, c, k - 1.) : mix(c, d, k - 2.);
    if (uN >= 6){ k = t * 4.; base = k < 1. ? mix(a, b, k) : k < 2. ? mix(b, uC3, k - 1.) : k < 3. ? mix(uC3, uC4, k - 2.) : mix(uC4, uC5, k - 3.); }   // a sixth colour extends the sweep
    vec2 sun = vec2(.12 * asp + (hash(vec2(uSeed, 4.)) - .5) * .3 * asp * step(1.5, uSeed), -.12 + (hash(vec2(9., uSeed)) - .5) * .25 * step(1.5, uSeed)) + .05 * uAmt * L;
    vec2 sd = (pw - sun) * vec2(.68, 1.);   // the glow is wider than tall
    float glow = exp(-dot(sd, sd) / pow(.34 * uScale, 2.));
    glow = clamp(mix(glow, smoothstep(0., 1., glow), uSoft) + GN * uGrain * .14, 0., 1.);
    col = lab2rgb(mix(base, uC2, glow * .95));
  } else {                    // grid glow
    float s = 10. + uDetail * 30.;
    vec2 g = abs(fract(pw * s / 2.) - .5);
    float line = 1. - smoothstep(0., .02 + uSoft * .03, min(g.x, g.y));
    vec2 c1 = .35 * vec2(cos(uPhase), sin(uPhase)) * uAmt + (vec2(hash(vec2(uSeed, 1.)), hash(vec2(2., uSeed))) - .5) * .4;
    float glow = exp(-dot(pw - c1, pw - c1) * (3. + (1. - uWarp) * 6.));
    col = K3 + line * mix(K2 * .12, K1 * .9, glow) + glow * K0 * .55;
  }
  // grain: fixed per pixel, so it reads as texture and the loop stays seamless
  col += GN * uGrain * .012;   // a touch of plain grain; most of it lives in the field above
  col += (hash(gl_FragCoord.xy * .913 + 3.1) - hash(gl_FragCoord.xy * .577 + 9.7)) / 255.;   // triangular dither
  gl_FragColor = vec4(clamp(col, 0., 1.), 1.);
}`;
const VERT = 'attribute vec2 p; varying vec2 vUv; void main(){ vUv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }';

const MODES = ['Mesh gradient', 'Grain gradient', 'Aurora', 'Silk waves', 'Contours', 'Halftone', 'Blobs', 'Glass ring', 'Dither', 'Grid glow', 'Light streaks', 'Chrome blob', 'Particle field', 'Gradient map'];
const ANIMS = ['Drift', 'Breathe', 'Swirl', 'Flow'];
const STUDIO_FROM = 14;   // modes from here on are the studio frames (studio.js)
const STUDIO_DEFAULT = ['#070D22', '#0E1A3A', '#2448D8', '#8FA8E8', '#F2B08F', '#FBD9C4'];
const hex = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
// sRGB hex to OKLab (Björn Ottosson's matrices), so the shader can mix colours perceptually
function lab(h){
  const lin = hex(h).map(c => c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4));
  const l = Math.cbrt(.4122214708 * lin[0] + .5363325363 * lin[1] + .0514459929 * lin[2]);
  const m = Math.cbrt(.2119034982 * lin[0] + .6806995451 * lin[1] + .1073969566 * lin[2]);
  const s = Math.cbrt(.0883024619 * lin[0] + .2817188376 * lin[1] + .6299787005 * lin[2]);
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
}

// finishing pass, run over every generator: soft bloom from the bright parts, a slight lens fringe that grows
// towards the edges, and a vignette. The scene is drawn to a texture first so this pass can sample it.
const POST = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uScene;
uniform vec2 uRes;
uniform float uBloom, uFringe, uVig;
uniform float uAngle, uLightDir, uLightAmt, uLightSpread, uGrainSize, uPackGrain;
uniform int uLight;                                    // 0 off, 1 edge, 2 corner, 3 horizon, 4 centre
uniform vec3 uLightCol, uLightDark;                // the light, and the palette's darkest colour for a horizon's planet
uniform vec2 uFlip;                                    // 1 mirrors that axis: puts the effect at the other side
vec3 tex(vec2 uv){ return texture2D(uScene, mix(uv, 1. - uv, uFlip)).rgb; }
float h1(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// grain cells of uGrainSize pixels, softly blended so coarse grain never shows square blocks
float sgrain(vec2 fc){
  if (uGrainSize <= 1.) return h1(fc);
  vec2 q = fc / uGrainSize, i = floor(q), f = fract(q); f = f * f * (3. - 2. * f);
  return mix(mix(h1(i), h1(i + vec2(1., 0.)), f.x), mix(h1(i + vec2(0., 1.)), h1(i + 1.), f.x), f.y);
}
// one soft light: how much of it reaches this point (0 to about 1). Horizon also sets PLANET, the shade under its rim.
float PLANET = 0.;
float lightMask(vec2 p, float asp){
  vec2 d = vec2(cos(uLightDir), sin(uLightDir));
  float ext = abs(d.x) * asp * .5 + abs(d.y) * .5;     // distance from the centre to the lit edge
  if (uLight == 1){ float t = ext - dot(p, d), w = .1 + .5 * uLightSpread; return exp(-t * t / (2. * w * w)); }
  if (uLight == 2){
    vec2 cp = vec2((d.x >= 0. ? .5 : -.5) * asp, d.y >= 0. ? .5 : -.5);
    vec2 q = p - cp; float w = .25 + .9 * uLightSpread;
    float along = dot(q, normalize(-cp)), across = dot(q, vec2(-normalize(cp).y, normalize(cp).x));   // a sweep, longer than it is wide
    return exp(-(along * along / (2. * w * w) + across * across / (2. * w * w * .35)));
  }
  if (uLight == 3){
    float R = 1.4 * max(asp, 1.), rim = ext - .32;     // a planet below the lit edge, its rim inside the frame
    float dr = length(p - d * (rim + R)) - R;          // < 0 inside the planet
    float line = exp(-dr * dr / (2. * pow(.012 + .03 * uLightSpread, 2.)));
    float halo = exp(-abs(dr) / (.08 + .45 * uLightSpread)) * (dr > 0. ? .55 : .12);   // the glow rises above the rim; the planet stays dark
    PLANET = smoothstep(0., -.06, dr);
    return line + halo;
  }
  float w = .15 + .6 * uLightSpread; return exp(-dot(p, p) / (2. * w * w));
}
// the scene with the light on it, at frame position uv (0 to 1); gr is grain for the light
vec3 lit(vec3 col, vec2 uv, float gr){
  if (uLight == 0) return col;
  uv = mix(uv, 1. - uv, uFlip);                        // the light flips with the picture
  float asp = uRes.x / uRes.y;
  PLANET = 0.;
  float m = lightMask((uv - .5) * vec2(asp, 1.), asp) * (1. + gr * .2);
  col = mix(col, uLightDark, PLANET * .8 * uLightAmt);   // the planet's dark side, in the palette's own darkest colour
  return 1. - (1. - col) * (1. - clamp(uLightCol * m * uLightAmt * .85, 0., .95));   // screen blend: lifts the darks
}
void main(){
  vec2 c = vUv - .5, suv = vUv;
  float asp = uRes.x / uRes.y;
  if (uAngle != 0.){                                    // rotate the picture, scaled just enough to cover the frame
    float co = cos(uAngle), si = sin(uAngle);
    vec2 q = mat2(co, -si, si, co) * (c * vec2(asp, 1.));
    q /= max(abs(co) + abs(si) / asp, abs(si) * asp + abs(co));
    suv = q / vec2(asp, 1.) + .5;
  }
  vec2 off = c * uFringe * .012;                       // fringe: red out, blue in, stronger at the edges
  vec3 col = lit(vec3(tex(suv + off).r, tex(suv).g, tex(suv - off).b), vUv, sgrain(gl_FragCoord.xy + 5.3) - .5);
  if (uBloom > 0.){
    vec3 b = vec3(0.); float ws = 0.;
    for (int i = 0; i < 24; i++){                       // a golden-angle disc of samples, bright parts only
      float fi = float(i), r = sqrt((fi + .5) / 24.) * .06, a = fi * 2.39996;
      vec2 o = vec2(cos(a), sin(a)) * r * vec2(uRes.y / uRes.x, 1.);
      vec3 s = lit(tex(suv + o), vUv + o, 0.);   // bloom sees the light too
      float w = 1. - r / .07;
      b += max(s - .55, 0.) * w; ws += w;
    }
    col += b / ws * uBloom * 2.2;
  }
  if (uPackGrain > 0.) col += (sgrain(gl_FragCoord.xy) - .5) * uPackGrain * .1;   // sized grain over pack looks
  col *= mix(1., smoothstep(.85, .2, length(c * vec2(1.05, 1.25))), uVig * .8);   // vignette
  gl_FragColor = vec4(col, 1.);
}`;

// Light field sits after the last pack frame, so adding it renumbered nothing
const lightField = () => STUDIO_FROM + (window.BG_PACKS || []).reduce((n, pk) => n + pk.frames.length, 0);

// the light's colour: the one picked, or the lightest colour of the palette in use
function lightColour(s){
  if (/^#[0-9a-f]{6}$/i.test(s.lightCol || '')) return s.lightCol;
  return (s.palette || ['#FFFFFF']).reduce((a, b) => lab(b)[0] > lab(a)[0] ? b : a);
}

// packs: a mode at or above STUDIO_FROM maps to one frame of one pack
function packFor(mode){
  let i = mode - STUDIO_FROM;
  if (i < 0) return null;   // core modes are not pack frames
  for (const pk of (window.BG_PACKS || [])){ if (i < pk.frames.length) return {pk, i}; i -= pk.frames.length; }
  return null;
}

// make a renderer on a canvas; draw(state, phase) paints one frame
function create(canvas){
  const gl2 = canvas.getContext('webgl2', {preserveDrawingBuffer: true, antialias: false});
  const gl = gl2 || canvas.getContext('webgl', {preserveDrawingBuffer: true, antialias: false});
  if (!gl) return null;
  // Programs are built in the background where the browser allows it (KHR_parallel_shader_compile), so a big
  // shader never freezes the page while it compiles; draw() simply waits a frame until it is ready.
  const PAR = gl.getExtension('KHR_parallel_shader_compile');
  const shq = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
  const ready = pr => { if (pr._ok) return true; if (PAR && !gl.getProgramParameter(pr, PAR.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { const shs = gl.getAttachedShaders(pr) || []; throw new Error(shs.map(x => gl.getShaderInfoLog(x)).join('\n') + gl.getProgramInfoLog(pr)); }
    return (pr._ok = true); };
  // link without waiting: errors are read later, in ready(), once the browser has finished
  const link = (vs, fs) => { const pr = gl.createProgram(); gl.attachShader(pr, shq(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, shq(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr); return pr; };
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const progs = {};
  // uniform locations are looked up lazily, the first time they are used, once the program has finished building
  const uniforms = (pr, names) => new Proxy({}, { get: (c, n) => n in c ? c[n] : (c[n] = gl.getUniformLocation(pr, n)) });
  function use(pr){ gl.useProgram(pr); const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0); }
  function program(key){
    if (progs[key]) return progs[key];
    if (key === 'main'){ const pr = link(VERT, FRAG); progs.main = {pr, U: uniforms(pr, ['uRes', 'uPhase', 'uSeed', 'uScale', 'uWarp', 'uSoft', 'uGrain', 'uDetail', 'uAmt', 'uMode', 'uAnim', 'uC0', 'uC1', 'uC2', 'uC3', 'uC4', 'uC5', 'uN', 'uGrainSize', 'uAngle'])}; }
    else if (key === 'post'){ const pr = link(VERT, POST); progs.post = {pr, U: uniforms(pr, ['uScene', 'uRes', 'uBloom', 'uFringe', 'uVig', 'uAngle', 'uLight', 'uLightDir', 'uLightAmt', 'uLightSpread', 'uLightCol', 'uLightDark', 'uGrainSize', 'uPackGrain', 'uFlip'])}; }
    else {
      const {pk, i} = packFor(+key.slice(1));
      const pr = link('#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.,1.);}', '#version 300 es\n' + pk.head + pk.frames[i].src);
      const pal = Array.from({length: pk.n}, (_, k) => pk.uni + k);
      progs[key] = {pr, U: uniforms(pr, ['R', 'T', 'L', 'G', 'M', ...pal])};
    }
    return progs[key];
  }
  // the scene texture, resized with the canvas
  let tex = null, fbo = null, tw = 0, th = 0;
  function target(sc = 1){
    if (tex && tw === Math.round(canvas.width * sc) && th === Math.round(canvas.height * sc)) return;
    tw = Math.round(canvas.width * sc); th = Math.round(canvas.height * sc);
    if (!tex){ tex = gl.createTexture(); fbo = gl.createFramebuffer(); }
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(k => gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR));
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(k => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE));
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  }
  const studio = s => s.mode >= STUDIO_FROM && !!gl2 && !!packFor(s.mode);
  // start building the two everyday programs straight away, in the background
  try { program('main'); program('post'); } catch (e) {}
  const api = {
    webgl2: !!gl2,
    draw(s, phase = 0){
      // still building: try again next frame, and keep the page responsive meanwhile
      { const key = s.mode >= STUDIO_FROM && !!gl2 && !!packFor(s.mode) ? 's' + s.mode : 'main'; if (!ready(program(key).pr) || !ready(program('post').pr)) { cancelAnimationFrame(api._w); api._w = requestAnimationFrame(() => api.draw(s, phase)); return false; } }   // false: not drawn yet
      // pack looks rotate in the finishing pass, which zooms in to cover the frame; draw their scene larger
      // (up to 4x, within the GPU's texture limit) so the zoom keeps its detail. Core generators rotate inside their own shader instead.
      const ang = (s.angle || 0) * Math.PI / 180, packRot = studio(s) && ang !== 0;
      const asp = canvas.width / canvas.height, cover = Math.max(Math.abs(Math.cos(ang)) + Math.abs(Math.sin(ang)) / asp, Math.abs(Math.sin(ang)) * asp + Math.abs(Math.cos(ang)));
      const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE), fitTex = maxTex / Math.max(canvas.width, canvas.height);
      target(packRot ? Math.max(1, Math.min(4, cover, fitTex)) : 1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, tw, th);
      if (studio(s)){
        const {pk, i} = packFor(s.mode), f = pk.frames[i], {pr, U} = program('s' + s.mode); use(pr);
        const L = s.loop || f.L;
        gl.uniform2f(U.R, tw, th); gl.uniform1f(U.L, L); gl.uniform1f(U.G, s.grain * 2);
        gl.uniform1f(U.T, s.animate ? phase / (Math.PI * 2) * L : 0);
        const pal = s.palette.length === pk.n ? s.palette : Object.values(pk.palettes)[0];
        pal.forEach((c, k) => gl.uniform3fv(U[pk.uni + k], hex(c)));
      } else {
        const {pr, U} = program('main'); use(pr);
        gl.uniform2f(U.uRes, tw, th);
        gl.uniform1f(U.uPhase, phase); gl.uniform1f(U.uSeed, s.seed); gl.uniform1f(U.uScale, s.scale); gl.uniform1f(U.uWarp, s.warp);
        gl.uniform1f(U.uSoft, s.soft); gl.uniform1f(U.uGrain, s.grain); gl.uniform1f(U.uDetail, s.detail); gl.uniform1f(U.uAmt, s.animate ? s.amount : 0);
        gl.uniform1i(U.uMode, s.mode === lightField() ? 14 : Math.min(s.mode, STUDIO_FROM - 1)); gl.uniform1i(U.uAnim, s.anim);
        const pal = s.palette.slice(0, 6); while (pal.length < 6) pal.push(pal[pal.length - 1]);
        pal.forEach((c, i) => gl.uniform3fv(U['uC' + i], lab(c)));
        gl.uniform1i(U.uN, Math.min(6, s.palette.length)); gl.uniform1f(U.uGrainSize, s.grainSize || 1); gl.uniform1f(U.uAngle, (s.angle || 0) * Math.PI / 180);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // finishing pass to the screen
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
      const {pr, U} = program('post'); use(pr);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(U.uScene, 0);
      gl.uniform2f(U.uRes, canvas.width, canvas.height); gl.uniform1f(U.uBloom, s.bloom || 0); gl.uniform1f(U.uFringe, s.fringe || 0); gl.uniform1f(U.uVig, s.vig || 0);
      const rad = d => (d || 0) * Math.PI / 180, gs = s.grainSize || 1;
      gl.uniform1f(U.uAngle, packRot ? ang : 0); /* only pack looks rotate here */ gl.uniform1i(U.uLight, s.light || 0); gl.uniform1f(U.uLightDir, rad(s.lightDir ?? 270));
      gl.uniform1f(U.uLightAmt, s.lightAmt ?? .6); gl.uniform1f(U.uLightSpread, s.lightSpread ?? .5); gl.uniform1f(U.uGrainSize, gs);
      gl.uniform3fv(U.uLightCol, hex(lightColour(s)));
      gl.uniform3fv(U.uLightDark, hex((s.palette || ['#000000']).reduce((a, b) => lab(b)[0] < lab(a)[0] ? b : a)));
      gl.uniform1f(U.uPackGrain, studio(s) && gs > 1 ? s.grain : 0);
      gl.uniform2f(U.uFlip, s.flipX ? 1 : 0, s.flipY ? 1 : 0);   // pack looks at grain size 1 keep their own grain only
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return true;   // drawn
    },
    release(){ gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
  return api;   // without this every caller got undefined, built a fresh renderer each frame and never drew
}
window.BG = {FRAG, VERT, POST, MODES, ANIMS, STUDIO_FROM, STUDIO_DEFAULT, create, packFor, lab, lightColour,
  get LIGHT_FIELD(){ return lightField(); },
  get names(){ return MODES.concat(...(window.BG_PACKS || []).map(pk => pk.names), ['Light field']); }};
})();
