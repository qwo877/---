import * as THREE from 'three';
import { inkGlobals } from '../render/inkMaterial';
import { LAYER_SKY } from '../render/postfx';

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w; // 永遠在最遠處
}
`;

// 天空：宣紙底、朱日、三層遠山剪影（愈遠愈淡）
const frag = /* glsl */ `
uniform vec3 uPaper;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uTime;
varying vec3 vDir;

float h11(float p) { return fract(sin(p * 127.1) * 43758.5453); }
float n1(float x) {
  float i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(h11(i), h11(i + 1.0), f);
}
float ridge(float a, float seed) {
  float s = 0.0, amp = 0.5, fr = 1.0;
  for (int i = 0; i < 5; i++) {
    s += amp * (1.0 - abs(n1(a * fr + seed) * 2.0 - 1.0));
    amp *= 0.5; fr *= 2.13;
  }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  float el = d.y;
  float az = atan(d.z, d.x);
  vec3 col = uPaper;

  // 天頂略亮、地平略暖
  col = mix(col * vec3(0.97, 0.95, 0.9), col * 1.02, smoothstep(-0.1, 0.6, el));

  // 朱日
  float sd = dot(d, normalize(uSunDir));
  float sun = smoothstep(0.9985, 0.9992, sd);
  col = mix(col, uSunColor, sun * 0.85);
  col = mix(col, uSunColor, smoothstep(0.985, 1.0, sd) * 0.08);

  // 三層遠山
  vec3 ink = vec3(0.118, 0.114, 0.106);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float scale = 5.0 + fi * 3.0;
    float h = 0.03 + 0.11 * ridge(az * scale, fi * 19.7) * (1.0 - fi * 0.22) - fi * 0.015;
    float body = smoothstep(h + 0.002, h - 0.004, el);
    // 山體由上往下漸淡（水墨暈開）
    float fade = smoothstep(h - 0.12, h, el);
    float amount = (0.34 - fi * 0.09) * mix(0.35, 1.0, fade);
    col = mix(col, mix(col, ink, 0.9), body * amount);
  }

  // 地平線以下的雲海底色
  col = mix(col, uPaper * 1.01, smoothstep(0.0, -0.08, el));

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uPaper: inkGlobals.uPaper,
      uSunDir: inkGlobals.uSunDir,
      uTime: inkGlobals.uTime,
      uSunColor: { value: new THREE.Color('#c8352e') },
    },
    vertexShader: vert,
    fragmentShader: frag,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), mat);
  sky.layers.set(LAYER_SKY);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.name = 'sky';
  return sky;
}
