"use client";

import { useEffect, useRef } from "react";

/**
 * The animated colour ribbon from the lambtech.in website, fixed behind every page:
 * content scrolls over it, the ribbon itself never moves with the page.
 * One WebGL fragment shader; pauses in background tabs, draws a still frame for
 * prefers-reduced-motion, and leaves a soft CSS gradient where WebGL isn't available.
 */
const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}
vec3 palette(float s){
  vec3 c0 = vec3(1.00, 0.72, 0.18);
  vec3 c1 = vec3(1.00, 0.42, 0.24);
  vec3 c2 = vec3(1.00, 0.25, 0.55);
  vec3 c3 = vec3(0.66, 0.24, 1.00);
  vec3 c4 = vec3(0.31, 0.27, 0.90);
  vec3 c5 = vec3(0.22, 0.74, 0.97);
  s = clamp(s, 0.0, 1.0) * 5.0;
  if (s < 1.0) return mix(c0, c1, s);
  if (s < 2.0) return mix(c1, c2, s - 1.0);
  if (s < 3.0) return mix(c2, c3, s - 2.0);
  if (s < 4.0) return mix(c3, c4, s - 3.0);
  return mix(c4, c5, s - 4.0);
}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  float aspect = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * aspect, uv.y);
  float t = uTime;
  float a = -0.50;
  vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * (p - vec2(aspect * 0.5, 0.5));
  float n = fbm(vec2(q.x * 0.85 + t * 0.045, t * 0.035));
  float centre = 0.17 * sin(q.x * 1.6 + t * 0.32) + 0.09 * sin(q.x * 3.2 - t * 0.24) + 0.28 * (n - 0.5);
  float d = q.y - centre;
  float width = 0.27 + 0.09 * sin(q.x * 1.25 + t * 0.21) + 0.05 * n;
  float inside = smoothstep(width, width * 0.30, abs(d));
  float fold = 0.5 + 0.5 * sin(d * 6.5 - q.x * 2.2 + n * 3.0 + t * 0.38);
  float silk = 0.5 + 0.5 * sin(d * 52.0 + q.x * 4.0 + n * 9.0 + t * 0.55);
  float s = q.x * 0.30 + 0.48 + d * 0.9 + 0.12 * sin(t * 0.13) + (n - 0.5) * 0.35;
  vec3 c = palette(s);
  c *= 0.80 + 0.26 * fold;
  c += 0.07 * silk;
  c = mix(c, vec3(1.0), 0.22 * pow(max(0.0, 1.0 - abs(d) / width), 7.0));
  c = mix(c, vec3(1.0), 0.18);
  float alpha = inside * 0.85;
  gl_FragColor = vec4(c * alpha, alpha);
}`;

export function Ribbon() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.className = "block size-full";
    const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false, alpha: true });
    if (!gl) return;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const uRes = gl.getUniformLocation(prog, "uRes");
    const uTime = gl.getUniformLocation(prog, "uTime");

    el.appendChild(canvas);
    el.dataset.live = "1";

    // The ribbon is a soft gradient, so drawing it at half resolution and letting the browser scale it up
    // looks the same and costs the GPU a quarter of the work, leaving it free for scrolling and clicks.
    const SCALE = 0.5;
    const draw = (t: number) => {
      const w = Math.max(1, Math.round(el.clientWidth * SCALE));
      const h = Math.max(1, Math.round(el.clientHeight * SCALE));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
      gl.uniform2f(uRes, w, h);
      gl.uniform1f(uTime, t);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    let raf = 0;
    let ro: ResizeObserver | undefined;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t0 = performance.now() - 8000;
    // The motion is slow, so 30 frames a second is plenty and halves the work again.
    let last = 0;
    const loop = (now: number) => {
      if (now - last >= 32) {
        last = now;
        draw((now - t0) / 1000);
      }
      raf = requestAnimationFrame(loop);
    };
    const sync = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(loop);
    };
    if (reduce) {
      draw(8);
      ro = new ResizeObserver(() => draw(8));
      ro.observe(el);
    } else {
      document.addEventListener("visibilitychange", sync);
      sync();
    }

    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      document.removeEventListener("visibilitychange", sync);
      canvas.remove();
      delete el.dataset.live;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, []);

  return <div ref={host} aria-hidden className="ribbon pointer-events-none fixed inset-0 -z-10" />;
}
