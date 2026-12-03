// Heat map pack (03-12-2026), made for the Claude recap and headed for jjt-canvas NEW.
// A flowing 'thermal' field: seven colour stops with short ramps between long plateaus, so the
// bands read like a heat map. Six looks, ported from the recap spike and mockup-v3:
// flood, edge glow, burst, rings, globe, and a quiet field for charts to sit on.
// Unlike the Studio and Textures packs these do not loop: T is seconds since the slide started,
// so each look can arrive (the field creeps in over the first 1.4 s). Callers pass
// { loop: 3600 } and phase = T / 3600 * 2π, which makes T plain seconds.
(() => {
const head = `precision highp float;
uniform vec2 R;uniform float T;uniform float L;uniform float G;
uniform vec3 uH0,uH1,uH2,uH3,uH4,uH5,uH6;
out vec4 O;
vec3 permute(vec3 x){ return mod(((x*34.)+1.)*x, 289.); }
float snoise(vec2 v){
  const vec4 C = vec4(.211324865405187,.366025403784439,-.577350269189626,.024390243902439);
  vec2 i = floor(v + dot(v, C.yy)); vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.,0.) : vec2(0.,1.);
  vec4 x12 = x0.xyxy + C.xxzz; x12.xy -= i1; i = mod(i, 289.);
  vec3 p = permute(permute(i.y + vec3(0., i1.y, 1.)) + i.x + vec3(0., i1.x, 1.));
  vec3 m = max(.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.); m = m*m; m = m*m;
  vec3 x = 2.*fract(p*C.www) - 1.; vec3 h = abs(x) - .5; vec3 ox = floor(x + .5); vec3 a0 = x - ox;
  m *= 1.79284291400159 - .85373472095314*(a0*a0 + h*h);
  vec3 g; g.x = a0.x*x0.x + h.x*x0.y; g.yz = a0.yz*x12.xz + h.yz*x12.yw;
  return 130.*dot(m, g);
}
float fbm2(vec2 p){ return snoise(p)*.62 + snoise(p*2.1 + vec2(3.1, 7.7))*.25; }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c,-s,s,c); }
// seven stops, short ramps, long plateaus
vec3 thermal(float t){
  vec3 P[7] = vec3[7](uH0,uH1,uH2,uH3,uH4,uH5,uH6);
  t = clamp(t, 0., 1.)*6.; vec3 c = P[0];
  for (int i = 0; i < 6; i++){ float w = clamp(t - float(i), 0., 1.); c = mix(c, P[i+1], smoothstep(.04, .96, w)); }
  return c;
}
float streaks(vec2 p, float t){
  vec2 q = rot(-.5)*p; q *= vec2(.42, 1.35);
  vec2 w = vec2(fbm2(q*.8 + vec2(0., t*.05)), fbm2(q*.8 + vec2(5.2, 1.3) - t*.04));
  return fbm2(q*1.6 + w*.9 + vec2(t*.08, 0.))*.5 + .5;
}
// how far the look has arrived: 0 at the slide's start, 1 by 1.4 s, ease-out cubic
float arrive(){ float k = 1. - clamp(T/1.4, 0., 1.); return 1. - k*k*k; }
// film grain, re-seeded 12 times a second
float grain(vec2 fc){ return fract(sin(dot(fc + floor(T*12.)*17.3, vec2(12.9898, 78.233)))*43758.5453) - .5; }
void finish(vec3 col){ O = vec4(col + grain(gl_FragCoord.xy)*.05*G, 1.); }
`;

const frames = [
  // Heat flood: the field floods in at 0.7 s, then pulls back to the lower right at 2.9 s
  { L: 3600, src: `
void main(){ vec2 uv = gl_FragCoord.xy/R; float asp = R.x/R.y; vec2 p = (uv - .5)*vec2(asp, 1.);
  float flood = smoothstep(.7, 1.6, T) - .62*smoothstep(2.9, 3.7, T);
  float v = streaks(p, T);
  float side = dot(p, normalize(vec2(1., -1.2)));
  float back = smoothstep(2.9, 3.7, T);
  float mask = mix(-1.2, 1.1, flood) + side*2.4*back - .15*back;
  finish(thermal((v - .5)*2.4 + .5*mask + .16)); }` },
  // Heat edge: the card's edges glow and the glow creeps inward as the slide arrives
  { L: 3600, src: `
void main(){ vec2 uv = gl_FragCoord.xy/R; float asp = R.x/R.y; vec2 p = (uv - .5)*vec2(asp, 1.);
  vec2 e = .5 - abs(uv - .5); float d = min(e.x*asp, e.y);
  finish(thermal(((streaks(p*1.4, T) - .5)*2.4 + .66)*exp(-d*mix(70., 19., arrive())))); }` },
  // Heat burst: streaks rush outward and the ring closes in around the number. Sampled on a circle, so no seam.
  { L: 3600, src: `
void main(){ vec2 uv = gl_FragCoord.xy/R; float asp = R.x/R.y; vec2 p = (uv - .5)*vec2(asp, 1.);
  vec2 c = p - vec2(0., .02); float r = length(c); vec2 dir = c/max(r, 1e-4);
  float v = fbm2(dir*1.8 + vec2(1., .6)*(r*1.1 - T*.25))*.5 + .5;
  float rays = pow(fbm2(dir*7. + vec2(.6, 1.)*(r*.8 - T*.4))*.5 + .5, 3.)*.7;
  float inner = mix(.62, .16, arrive());
  finish(thermal((v*.85 + rays)*smoothstep(inner, inner + .54, r)*1.05)); }` },
  // Heat rings: concentric rings that build, pulse faster, then settle back to make room for the text
  { L: 3600, src: `
void main(){ vec2 uv = gl_FragCoord.xy/R; float asp = R.x/R.y; vec2 p = (uv - .5)*vec2(asp, 1.);
  vec2 c = p - vec2(0., .03); float r = length(c) + .025*fbm2(c*3. + T*.3);
  float hold = smoothstep(0., 2.6, T), fade = 1. - .75*smoothstep(2.6, 3.2, T);
  float ring = .5 + .5*sin(r*34. - T*(2. + hold*3.));
  float env = smoothstep(.46, .1, abs(r - .22 - hold*.04));
  finish(thermal((ring*.75 + .2)*env*fade*(.7 + hold*.5)*arrive())); }` },
  // Heat globe: a turning thermal globe with a soft halo, fading up as it arrives
  { L: 3600, src: `
void main(){ vec2 uv = gl_FragCoord.xy/R; float asp = R.x/R.y; vec2 p = (uv - .5)*vec2(asp, 1.);
  vec2 c = p - vec2(0., .15); float Rg = .24, d = length(c); vec3 col;   // smaller than the mockup's, so it clears the top pill
  if (d < Rg){
    float z = sqrt(Rg*Rg - d*d);
    float lon = atan(c.x, z) + T*.12, lat = asin(clamp(c.y/Rg, -1., 1.));
    float land = fbm2(vec2(lon*1.05, lat*1.5) + 3.);
    float light = .55 + .45*dot(normalize(vec3(c, z)), normalize(vec3(-.4, .5, .75)));
    col = land > .05 ? thermal((.3 + (land - .05)*2.2)*light + .08) : mix(uH0, uH1, .6*light);
  } else col = mix(uH0, uH3, exp(-(d - Rg)*16.)*.75);
  col = mix(col, uH1, smoothstep(.1, -.4, p.y)*.6);
  finish(mix(uH0, col, arrive())); }` },
  // Heat field: a quiet, low edge glow for charts and grids to sit on
  { L: 3600, src: `
void main(){ vec2 uv = gl_FragCoord.xy/R; float asp = R.x/R.y; vec2 p = (uv - .5)*vec2(asp, 1.);
  vec2 e = .5 - abs(uv - .5); float d = min(e.x*asp, e.y);
  finish(thermal(((streaks(p*1.4, T) - .5)*2.4 + .66)*exp(-d*mix(40., 12., arrive()))*.55)); }` },
];

window.BG_PACKS = window.BG_PACKS || [];
window.BG_PACKS.push({ id: 'heatmap', label: 'Heat map', uni: 'uH', n: 7, loop: false,
  roles: 'base, deep, mid, light, cool, green, hot', head,
  names: ['Heat flood', 'Heat edge', 'Heat burst', 'Heat rings', 'Heat globe', 'Heat field'], frames,
  palettes: {
    Violet: ['#232325', '#2b2658', '#5a4fc4', '#9a9cf6', '#88bfe8', '#6b8f2e', '#f8cd7a'],
    Coral: ['#232325', '#4a2430', '#c95a52', '#f29a8a', '#45b4d8', '#3dcf94', '#d8f6ff'],
    Lime: ['#1f211c', '#2c3a24', '#4f7a2e', '#9ac24a', '#f07a60', '#79d3e6', '#eef7c8'],
  } });
})();
