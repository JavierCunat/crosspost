// Animated stage backgrounds (one WebGL fragment shader, several modes). "none" disables it.
// Falls back to a flat gradient without WebGL, and to a still frame under reduced motion.
export const THEMES = {
  ocean:  { mode: 0, label: "Ocean",  swatch: "linear-gradient(160deg,#2a8db3,#0d4569)", a: [0.05, 0.27, 0.42], b: [0.15, 0.52, 0.66], c: [0.85, 0.97, 1.00], speed: 0.40 },
  aurora: { mode: 1, label: "Aurora", swatch: "linear-gradient(160deg,#0b1026,#1c7f6a 55%,#6a4bb3)", a: [0.03, 0.05, 0.13], b: [0.10, 0.55, 0.45], c: [0.45, 0.30, 0.75], speed: 0.25 },
  night:  { mode: 2, label: "Night",  swatch: "radial-gradient(circle at 30% 30%,#2b2f5a,#070a1a)", a: [0.03, 0.04, 0.10], b: [0.14, 0.16, 0.34], c: [1.00, 0.98, 0.92], speed: 0.30 },
  lava:   { mode: 3, label: "Lava",   swatch: "linear-gradient(160deg,#ff8a3d,#b3123f 60%,#3a0a1e)", a: [0.22, 0.04, 0.10], b: [0.70, 0.10, 0.25], c: [1.00, 0.58, 0.25], speed: 0.18 },
  none:   { mode: -1, label: "Plain", swatch: "#f1f1f4" },
};

const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;
const FRAG = `
precision mediump float;
uniform vec2 u_res; uniform float u_t; uniform int u_mode; uniform vec3 u_a, u_b, u_c;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= .5; } return v; }

// 0 — water caustics (after Dave Hoskins' water turbulence)
vec3 ocean(vec2 uv, float t) {
  float aspect = u_res.x / u_res.y;
  vec2 p = mod(vec2(uv.x * aspect, uv.y) * 0.9 * 6.2831, 6.2831) - 250.0;
  vec2 i = p; float c = 1.0; float inten = 0.005;
  for (int n = 0; n < 5; n++) {
    float tt = t * (1.0 - 3.5 / float(n + 1));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
  }
  c /= 5.0; c = 1.17 - pow(c, 1.4); float v = pow(abs(c), 8.0) * 0.9;
  float depth = smoothstep(0.0, 1.0, uv.y * 0.85 + uv.x * 0.15);
  return mix(u_a, u_b, depth) + u_c * v * 0.55;
}
// 1 — aurora ribbons over a dark sky
vec3 aurora(vec2 uv, float t) {
  vec3 col = mix(u_a, u_a * 1.6, uv.y);
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float y = 0.35 + 0.18 * fk + 0.12 * sin(uv.x * 3.0 + t * 0.6 + fk * 1.7) + 0.08 * fbm(vec2(uv.x * 2.5 + t * 0.15, fk));
    float band = exp(-pow((uv.y - y) * (7.0 - fk), 2.0));
    float shimmer = 0.6 + 0.4 * fbm(vec2(uv.x * 9.0 - t * 0.4, uv.y * 3.0 + fk));
    vec3 tint = mix(u_b, u_c, fk * 0.5);
    col += tint * band * shimmer * 0.65;
  }
  // a few faint stars
  vec2 g = floor(uv * u_res / 3.0); float s = hash(g); col += vec3(step(0.997, s) * 0.5);
  return col;
}
// 2 — star field with twinkle and a soft nebula
vec3 night(vec2 uv, float t) {
  vec3 col = mix(u_a, u_b, pow(uv.y, 1.5));
  col += u_b * 0.6 * fbm(uv * 3.0 + vec2(t * 0.02, 0.0)) * (1.0 - uv.y);
  vec2 px = uv * u_res;
  for (int l = 0; l < 2; l++) {
    float scale = l == 0 ? 2.2 : 4.5;
    vec2 g = floor(px / scale); float h = hash(g + float(l) * 7.0);
    if (h > (l == 0 ? 0.9985 : 0.9994)) {
      float tw = 0.55 + 0.45 * sin(t * (1.5 + 3.0 * hash(g.yx)) + h * 50.0);
      col += u_c * tw * (l == 0 ? 0.6 : 1.0);
    }
  }
  return col;
}
// 3 — lava lamp: moving metaballs, soft threshold
vec3 lava(vec2 uv, float t) {
  float aspect = u_res.x / u_res.y; vec2 p = vec2(uv.x * aspect, uv.y);
  float f = 0.0;
  for (int k = 0; k < 6; k++) {
    float fk = float(k);
    vec2 c = vec2(0.5 * aspect + 0.35 * aspect * sin(t * (0.5 + 0.13 * fk) + fk * 2.1), 0.5 + 0.4 * cos(t * (0.4 + 0.11 * fk) + fk * 1.3));
    float r = 0.12 + 0.06 * sin(fk * 3.7 + t * 0.3);
    f += r * r / dot(p - c, p - c);
  }
  float blob = smoothstep(0.9, 1.4, f);
  float rim = smoothstep(0.9, 1.0, f) - smoothstep(1.2, 1.6, f);
  vec3 col = mix(u_a, u_a * 1.4, uv.y);
  col = mix(col, u_b, blob);
  col += u_c * rim * 0.55;
  return col;
}
void main() {
  vec2 uv = gl_FragCoord.xy / u_res; vec3 col;
  if (u_mode == 0) col = ocean(uv, u_t); else if (u_mode == 1) col = aurora(uv, u_t); else if (u_mode == 2) col = night(uv, u_t); else col = lava(uv, u_t);
  float vig = smoothstep(1.35, 0.35, length(uv - 0.5));
  col *= 0.88 + 0.12 * vig;
  gl_FragColor = vec4(col, 1.0);
}`;

export function mountWater(canvas, initial = "ocean") {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false });
  let theme = THEMES[initial] ? initial : "ocean";
  let raf = 0; const start = performance.now();

  const fallback = () => {
    const t = THEMES[theme];
    canvas.style.display = "none";
    canvas.parentElement.style.background = t && t.mode >= 0 ? t.swatch : "#f1f1f4";
  };
  if (!gl) { fallback(); return { setTheme: (k) => { theme = k; fallback(); } }; }

  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog); gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = (n) => gl.getUniformLocation(prog, n);
  const u = { res: U("u_res"), t: U("u_t"), mode: U("u_mode"), a: U("u_a"), b: U("u_b"), c: U("u_c") };

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const w = Math.floor(canvas.clientWidth * dpr), h = Math.floor(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
  }
  function frame(now) {
    const t = THEMES[theme];
    if (!t || t.mode < 0) { fallback(); return; }
    canvas.style.display = ""; canvas.parentElement.style.background = "";
    resize();
    gl.uniform2f(u.res, canvas.width, canvas.height);
    gl.uniform1f(u.t, reduce ? 4.0 : ((now - start) / 1000) * t.speed);
    gl.uniform1i(u.mode, t.mode);
    gl.uniform3fv(u.a, t.a); gl.uniform3fv(u.b, t.b); gl.uniform3fv(u.c, t.c);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!reduce && !document.hidden) raf = requestAnimationFrame(frame);
  }
  const kick = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) kick(); });
  addEventListener("resize", kick);
  kick();
  return { setTheme: (k) => { theme = THEMES[k] ? k : "ocean"; kick(); } };
}
