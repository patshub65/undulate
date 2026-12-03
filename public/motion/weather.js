/* Weather: the slow, grainy colour field behind every page, and the rippling wordmark on the homepage.
   One fixed WebGL2 canvas behind the content, no library, no requests.
     - Field: six soft lights in the palette, stretched and slowly turning, drift on their own and with the scroll,
       drawn at a tenth of the screen's resolution so they stay blurred, then grain on top at full resolution.
     - Wordmark: the element marked [data-wordmark] is drawn into the same canvas. The pointer over it sends rings
       out like sound from a speaker; the rings push the letters and thicken or thin the ink as they pass.
       A tap does the same on a phone, and a slow pulse plays when nobody touches it. Scrolling the hero away
       flattens the word into a moving waveform.
   Reduced motion: one still frame, redrawn only on scroll and resize. Without WebGL2 nothing happens, and the
   CSS fields and the wordmark's own text remain (html.has-weather and html.has-word switch them off).
   Loaded as a classic script from src/layouts/BaseLayout.astro, after motion.js. */
(function () {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  if (!gl) return;
  // A software renderer (no GPU: SwiftShader, llvmpipe) draws every frame on the CPU, which stalls the page.
  // Those devices keep the CSS fields. ?weather=force overrides this for checking renders in headless browsers.
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer) && !/[?&]weather=force/.test(location.search)) return;

  // Palette (src/styles/tokens.css). Each light: colour, centre (x as a share of the width, y in screen heights),
  // radii (screen heights) and how far it may tint the paper. Caps keep muted text above 4.5:1 everywhere.
  const PAPER = '#ede6da', INK = '#191a18', VIOLET = '#4c33f2';
  const LIGHTS = [
    ['#b893ff', 0.92, 0.16, 0.62, 0.26, 0.62], // lilac, top right of the hero
    ['#f2a0df', 0.04, 0.02, 0.56, 0.24, 0.56], // orchid, top left
    ['#4c33f2', 0.72, 0.42, 0.42, 0.12, 0.3],  // violet, a narrow band behind the wordmark
    ['#33f5bc', 0.08, 1.02, 0.58, 0.22, 0.46], // mint
    ['#f2d833', 0.86, 1.5, 0.5, 0.2, 0.42],    // yellow
    ['#f2a0df', 0.34, 1.98, 0.6, 0.24, 0.5],   // orchid again, lower down
  ];
  const PERIOD = 2.4; // the lights repeat every 2.4 screen heights of field, so a long page never runs out
  const PARALLAX = 0.45; // how fast the field moves against the page while scrolling
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

  const VERT = `#version 300 es
in vec2 p; out vec2 v;
void main() { v = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

  const FIELD = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform vec2 uRes; uniform float uTime, uScroll;
uniform vec3 uPaper; uniform vec3 uCol[6]; uniform vec4 uPt[6]; uniform float uCap[6];
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  float aspect = uRes.x / uRes.y;
  vec2 p = vec2(v.x * aspect, 1.0 - v.y + uScroll);
  p += 0.26 * vec2(noise(p * 1.4 + vec2(0.0, uTime * 0.05)), noise(p * 1.4 + vec2(5.2, -uTime * 0.04))) - 0.13;
  vec3 c = uPaper;
  for (int i = 0; i < 6; i++) {
    float k = float(i), ph = k * 1.7;
    vec4 q = uPt[i];
    vec2 ctr = vec2(q.x * aspect + 0.16 * aspect * sin(uTime * (0.05 + 0.013 * k) + ph),
                    q.y + 0.1 * sin(uTime * (0.04 + 0.011 * k) + ph * 1.3));
    vec2 d = p - ctr;
    d.y -= ${PERIOD.toFixed(2)} * floor(d.y / ${PERIOD.toFixed(2)} + 0.5);
    float a = -0.35 + 0.5 * sin(uTime * 0.03 + ph);
    d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d / q.zw;
    c = mix(c, uCol[i], exp(-dot(d, d)) * uCap[i]);
  }
  o = vec4(c, 1.0);
}`;

  const RIPPLES = 16;
  const COMPOSE = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform sampler2D uField, uText;
uniform vec2 uRes; uniform float uDpr, uTime, uSeed;
uniform vec4 uWord; uniform vec2 uPad; uniform float uWordOn, uSquash, uFlat;
uniform vec4 uRip[${RIPPLES}]; uniform float uLambda, uSpeed;
uniform vec3 uInk, uViolet;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec3 c = texture(uField, v).rgb;
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr; // CSS pixels, y down, like getBoundingClientRect
  if (uWordOn > 0.5) {
    vec2 l = px - uWord.xy;
    if (all(greaterThan(l, -uPad)) && all(lessThan(l, uWord.zw + uPad))) {
      float a = 0.0; vec2 disp = vec2(0.0);
      for (int i = 0; i < ${RIPPLES}; i++) {
        vec4 r = uRip[i];
        float age = uTime - r.z;
        if (r.w <= 0.0 || age < 0.0) continue;
        vec2 dv = l - r.xy; float dist = length(dv) + 1e-3;
        float x = dist - age * uSpeed;                    // < 0 behind the front
        float lead = exp(-max(x, 0.0) * max(x, 0.0) / (uLambda * uLambda * 0.1));
        float tail = exp(min(x, 0.0) / (uLambda * 3.5));
        float amp = r.w * exp(-age * 0.55) / (1.0 + dist / (uWord.w * 3.0)) * smoothstep(0.0, uLambda * 0.8, dist);
        float s = sin(x * 6.2832 / uLambda) * lead * tail * amp;
        a += s; disp += dv / dist * s;
      }
      vec2 q = l - disp * uWord.w * 0.06;
      // Scrolling away: the word squashes toward its middle line, which starts to travel like a waveform.
      float cy = uWord.w * 0.5;
      float wave = sin(q.x / uWord.z * 12.57 - uTime * 2.0) * uWord.w * 0.16 * uFlat;
      q.y = (q.y - cy - wave) / uSquash + cy;
      vec2 tuv = (q + uPad) / (uWord.zw + 2.0 * uPad);
      float m = textureLod(uText, tuv, 1.6).r;
      float thr = 0.44 - clamp(a, -1.0, 1.0) * 0.2;
      float w = max(fwidth(m), 0.02);
      float ink = smoothstep(thr - w, thr + w, m);
      vec3 inkCol = mix(uInk, uViolet, smoothstep(0.12, 0.55, a) * 0.6); // crests only
      c = mix(c, inkCol, ink);
    }
  }
  c += (hash(floor(gl_FragCoord.xy) + uSeed) - 0.5) * 0.075; // grain
  o = vec4(c, 1.0);
}`;

  function program(fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }

  let fieldProg, composeProg;
  try { fieldProg = program(FIELD); composeProg = program(COMPOSE); } catch (e) { console.warn('[weather]', e); return; }

  // One triangle that covers the screen.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  function texture(filter) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  const fieldTex = texture(gl.LINEAR), textTex = texture(gl.LINEAR_MIPMAP_LINEAR);
  const fbo = gl.createFramebuffer();
  let fieldW = 0, fieldH = 0;

  // Static uniforms.
  gl.useProgram(fieldProg.p);
  gl.uniform3fv(fieldProg.u.uPaper, rgb(PAPER));
  gl.uniform3fv(fieldProg.u.uCol, LIGHTS.flatMap(l => rgb(l[0])));
  gl.uniform4fv(fieldProg.u.uPt, LIGHTS.flatMap(l => l.slice(1, 5)));
  gl.uniform1fv(fieldProg.u.uCap, LIGHTS.map(l => l[5]));
  gl.useProgram(composeProg.p);
  gl.uniform1i(composeProg.u.uField, 0); gl.uniform1i(composeProg.u.uText, 1);
  gl.uniform3fv(composeProg.u.uInk, rgb(INK)); gl.uniform3fv(composeProg.u.uViolet, rgb(VIOLET));

  let cssW = 0, cssH = 0, dpr = 1;
  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 1.5);
    cssW = innerWidth; cssH = innerHeight;
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
    fieldW = Math.max(32, Math.round(cssW / 10)); fieldH = Math.max(32, Math.round(cssH / 10));
    gl.bindTexture(gl.TEXTURE_2D, fieldTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, fieldW, fieldH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fieldTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ---- Wordmark -------------------------------------------------------------------------------------------------
  const wordEl = document.querySelector('[data-wordmark]');
  const heroEl = wordEl && (wordEl.closest('[data-hero]') || wordEl.parentElement);
  let word = null; // { w, h, pad } in CSS px once its texture is drawn
  const rip = new Float32Array(RIPPLES * 4);
  let ripNext = 0, lastEmit = -10, lastX = -1e4, lastY = -1e4;

  function drawWord() {
    if (!wordEl) return;
    const r = wordEl.getBoundingClientRect(), cs = getComputedStyle(wordEl);
    const size = parseFloat(cs.fontSize), pad = Math.round(r.height * 0.35);
    const scale = Math.min(2, dpr * 1.25);
    const c = document.createElement('canvas');
    c.width = Math.ceil((r.width + 2 * pad) * scale); c.height = Math.ceil((r.height + 2 * pad) * scale);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.scale(scale, scale);
    ctx.font = `${cs.fontWeight} ${size}px ${cs.fontFamily}`;
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic';
    const text = wordEl.textContent.trim(), track = parseFloat(cs.letterSpacing) || 0;
    const m = ctx.measureText(text);
    const y = pad + (r.height - m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2 + m.actualBoundingBoxAscent;
    if ('letterSpacing' in ctx) {
      // Whole word, so kerning matches the page.
      ctx.letterSpacing = `${track}px`;
      ctx.fillText(text, pad, y); // the element's box starts where its text starts
    } else {
      // Older Safari: letter by letter, tracking added by hand.
      const widths = [...text].map(ch => ctx.measureText(ch).width);
      let x = pad;
      [...text].forEach((ch, i) => { ctx.fillText(ch, x, y); x += widths[i] + track; });
    }
    gl.bindTexture(gl.TEXTURE_2D, textTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    word = { w: r.width, h: r.height, pad };
    document.documentElement.classList.add('has-word');
  }

  function emit(x, y, strength, delay = 0) {
    rip.set([x, y, now() + delay, strength], ripNext * 4);
    ripNext = (ripNext + 1) % RIPPLES;
    lastEmit = now();
  }
  const t0 = performance.now();
  const now = () => (performance.now() - t0) / 1000;

  if (wordEl && !reduced) {
    const local = e => { const r = wordEl.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, r]; };
    const inside = (x, y, r) => word && x > -word.pad * 0.5 && y > -word.pad * 0.5 && x < r.width + word.pad * 0.5 && y < r.height + word.pad * 0.5;
    addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const [x, y, r] = local(e);
      if (!inside(x, y, r)) { lastX = -1e4; return; }
      const moved = Math.hypot(x - lastX, y - lastY), t = now();
      if (moved > r.height * 0.45 || (moved > 6 && t - lastEmit > 0.18)) {
        const speed = moved / Math.max(t - lastEmit, 1 / 60);
        emit(x, y, Math.min(1, Math.max(0.35, speed / 1400)));
        lastX = x; lastY = y;
      }
    }, { passive: true });
    addEventListener('pointerdown', e => {
      const [x, y, r] = local(e);
      if (inside(x, y, r)) emit(x, y, 1);
    }, { passive: true });
  }

  // ---- Loop -----------------------------------------------------------------------------------------------------
  let seed = 0, frame = 0, dirty = true;
  function render() {
    const t = reduced ? 12 : now();
    const scroll = reduced ? 0 : (scrollY / cssH) * PARALLAX;

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, fieldW, fieldH);
    gl.useProgram(fieldProg.p);
    gl.uniform2f(fieldProg.u.uRes, cssW, cssH);
    gl.uniform1f(fieldProg.u.uTime, t); gl.uniform1f(fieldProg.u.uScroll, scroll);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(composeProg.p);
    const u = composeProg.u;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fieldTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, textTex);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(u.uRes, canvas.width, canvas.height); gl.uniform1f(u.uDpr, dpr);
    gl.uniform1f(u.uTime, t);
    if (++frame % 4 === 0 && !reduced) seed = (seed + 37.7) % 1000; // grain changes at about 15 fps
    gl.uniform1f(u.uSeed, seed);

    let on = 0;
    if (word) {
      const r = wordEl.getBoundingClientRect();
      if (r.bottom > -word.pad && r.top < cssH + word.pad) {
        on = 1;
        gl.uniform4f(u.uWord, r.left, r.top, word.w, word.h);
        gl.uniform2f(u.uPad, word.pad, word.pad);
        const h = heroEl.getBoundingClientRect();
        const p = reduced ? 0 : Math.min(1, Math.max(0, -h.top / (h.height * 0.6)));
        const e = p * p * (3 - 2 * p);
        gl.uniform1f(u.uSquash, 1 - 0.93 * e); gl.uniform1f(u.uFlat, e);
        gl.uniform4fv(u.uRip, rip);
        gl.uniform1f(u.uLambda, word.h * 0.3); gl.uniform1f(u.uSpeed, word.h * 1.3);
        // A slow pulse when nobody plays with it.
        if (!reduced && t - lastEmit > 3.8 && p < 0.05) emit(word.w * (0.15 + 0.7 * Math.random()), word.h * (0.3 + 0.4 * Math.random()), 0.55);
      }
    }
    gl.uniform1f(u.uWordOn, on);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function loop() { render(); requestAnimationFrame(loop); }
  function stillFrame() { if (dirty) return; dirty = true; requestAnimationFrame(() => { dirty = false; render(); }); }

  async function start() {
    resize();
    canvas.className = 'weather';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.prepend(canvas);
    document.documentElement.classList.add('has-weather');
    if (wordEl) {
      try { await document.fonts.load(`600 100px ${getComputedStyle(wordEl).fontFamily}`); } catch (_) {}
      drawWord();
      if (!reduced) emit(word.w * 0.5, word.h * 0.5, 1, 0.5); // the word's first sound, as the page arrives
    }
    render();
    requestAnimationFrame(() => canvas.classList.add('is-on'));
    let resizeTimer;
    addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { resize(); drawWord(); if (reduced) stillFrame(); }, 150);
    });
    if (reduced) { dirty = false; addEventListener('scroll', stillFrame, { passive: true }); }
    else requestAnimationFrame(loop);
  }

  // After the page has painted, so the shaders never compete with the first render.
  const go = () => ('requestIdleCallback' in window ? requestIdleCallback(start, { timeout: 600 }) : setTimeout(start, 60));
  document.readyState === 'complete' ? go() : addEventListener('load', go, { once: true });
})();
