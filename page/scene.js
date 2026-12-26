// Draws the galaxy with WebGL2: a black hole that bends light, stars, light trails and smoke.
// It knows nothing about chats. The page hands it points and lines once per frame.

/** The size of the black hole. The cloud of stars around it has radius 1. */
export const HOLE = 0.042
/** Seen from outside, its shadow looks this much bigger than it is. */
export const SHADOW = HOLE * 2.6

const COMETS = 12
const TAIL = 72
const SWIRL = 3400
const FAR = 2400
/** Tiny spiral galaxies, far behind everything. */
const SPIRALS = 26
/** Numbers per star: place 3, size, light, sparkle, warmth, color, mark. */
export const STAR = 9
/** Numbers per end of a line: place 3, light, and how far along a pulse is. */
export const END = 5
export const MAX_CLOUDS = 12
/** The mark of a star Claude is working on right now, and of a far galaxy. */
export const BUSY = 1
const SPIRAL = 2
/** A thought of the open chat, lit by its star, and a star that calls for you. */
export const PLANET = 3
export const CALLS = 4

const CAMERA = `
uniform vec3 uEye, uRight, uUp, uAhead;
uniform vec2 uLens, uShift;
`

const NOISE = `
float hash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.103, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`

const SCREEN_VERTEX = `#version 300 es
out vec2 vAt;
void main() {
  vAt = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vAt * 2.0 - 1.0, 0, 1);
}`

const RAY = `
vec3 rayAt(vec2 at) {
  vec2 p = (at * 2.0 - 1.0 - uShift) * uLens;
  return normalize(uAhead + uRight * p.x + uUp * p.y);
}
`

// Light follows a curve around the hole. Each step bends the ray a little, and every
// time it crosses the flat disk of hot gas, that spot of the disk adds its light.
const HOLE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
out vec4 color;
${CAMERA}
uniform vec3 uAxis;
uniform float uTime, uBorn, uBright;
uniform sampler2D uSmoke;
${NOISE}
${RAY}
const float INNER = 2.5;
const float OUTER = 9.8;

vec4 gas(vec3 hit, float r, vec3 ray) {
  float t = (r - INNER) / (OUTER - INNER);
  vec3 a = normalize(cross(uAxis, vec3(0.0, 0.0, 1.0)));
  vec3 b = cross(uAxis, a);
  float angle = atan(dot(hit, b), dot(hit, a));
  // The inside turns faster. Two copies take turns so the pattern never winds up.
  float turn = 5.5 * pow(r, -1.5);
  float grain = 0.0;
  for (int i = 0; i < 2; i++) {
    float phase = fract(uTime / 14.0 + float(i) * 0.5);
    float at = angle - turn * (phase - 0.5) * 14.0;
    vec3 ring = vec3(cos(at), sin(at), float(i) * 7.0);
    float wide = noise(vec3(ring.xy * 2.6, r * 1.7 + ring.z));
    float fine = noise(vec3(ring.xy * 6.5, r * 7.5 + ring.z));
    float dust = noise(vec3(ring.xy * 17.0, r * 15.0 + ring.z));
    float strand = noise(vec3(ring.xy * 9.0, r * 38.0 + ring.z));
    float flare = pow(noise(vec3(ring.xy * 1.7, r * 0.8 + ring.z + uTime * 0.05)), 5.0);
    grain += (wide * 0.44 + fine * 0.3 + dust * 0.2 + strand * 0.2 + flare * 1.3) * (1.0 - abs(2.0 * phase - 1.0));
  }
  float body = smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.3, t);
  body *= smoothstep(0.18, 0.95, grain + 0.32 * (1.0 - t)) * 1.5;
  float heat = pow(1.0 - t, 1.7);
  vec3 glow = mix(vec3(0.5, 0.19, 0.07), vec3(1.0, 0.6, 0.29), smoothstep(0.0, 0.42, heat));
  glow = mix(glow, vec3(1.0, 0.92, 0.78), smoothstep(0.36, 0.9, heat));
  // Gas coming toward us looks brighter than gas moving away.
  float speed = sqrt(0.42 / r);
  float toward = dot(normalize(cross(uAxis, hit)), -ray) * speed;
  float boost = pow(sqrt(1.0 - speed * speed) / (1.0 - toward), 2.6);
  return vec4(glow * body * (0.34 + 2.5 * heat * heat) * boost, clamp(body * 1.1, 0.0, 0.94));
}

// Small stars behind the hole. Bent light smears them into arcs around it.
float behind(vec3 way) {
  vec3 p = way * 46.0;
  vec3 cell = floor(p);
  float lucky = hash(cell + 11.0);
  vec3 off = fract(p) - 0.5 - (vec3(hash(cell + 3.0), hash(cell + 5.0), hash(cell + 7.0)) - 0.5) * 0.5;
  return step(0.86, lucky) * exp(-dot(off, off) * 95.0) * (0.4 + 5.0 * (lucky - 0.86));
}

void main() {
  color = vec4(0);
  vec3 ray = rayAt(vAt);
  vec3 first = ray;
  vec3 at = uEye / ${HOLE.toFixed(4)};
  float along = -dot(at, ray);
  float miss = sqrt(max(dot(at, at) - along * along, 0.0));
  if (miss > 13.0) return;
  float enter = along - sqrt(196.0 - miss * miss);
  at += ray * max(enter, 0.0);
  float spin = dot(cross(at, ray), cross(at, ray));
  vec3 light = vec3(0);
  float open = 1.0;
  bool isCaught = false;
  float side = dot(at, uAxis);
  for (int i = 0; i < 190; i++) {
    float r = length(at);
    if (r < 1.02) { isCaught = true; break; }
    if (r > 14.2 && dot(at, ray) > 0.0) break;
    float dt = r * mix(0.036, 0.062, smoothstep(1.4, 4.0, r));
    ray += -1.5 * spin * at / pow(r, 5.0) * dt;
    vec3 next = at + ray * dt;
    float other = dot(next, uAxis);
    if (side * other < 0.0) {
      vec3 hit = mix(at, next, side / (side - other));
      float far = length(hit);
      if (far > INNER && far < OUTER) {
        vec4 spot = gas(hit, far, normalize(ray));
        light += spot.rgb * open;
        open *= 1.0 - spot.a;
      }
    }
    side = other;
    at = next;
    if (open < 0.02) break;
  }
  if (isCaught) open = 0.0;
  // What gets past the hole shows the sky from where the light really came from.
  vec3 way = normalize(ray);
  float ahead = dot(way, uAhead);
  float inside = smoothstep(13.0, 8.0, miss) * step(0.05, ahead);
  vec2 from = ((vec2(dot(way, uRight), dot(way, uUp)) / (max(ahead, 0.05) * uLens) + uShift) + 1.0) * 0.5;
  float bend = 1.0 - dot(way, first);
  vec3 sky = texture(uSmoke, from).rgb + vec3(0.8, 0.88, 1.0) * behind(way) * smoothstep(0.0002, 0.012, bend) * 1.5;
  vec3 passed = sky * open * inside;
  color = vec4(light * uBorn * uBright + passed * smoothstep(0.0, 0.25, uBorn), (1.0 - open * (1.0 - inside)) * smoothstep(0.0, 0.25, uBorn));
}`

const SMOKE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
out vec4 color;
${CAMERA}
uniform float uTime, uBorn;
uniform vec4 uCloud[${MAX_CLOUDS}];
uniform vec3 uTint[${MAX_CLOUDS}];
uniform int uClouds;
${NOISE}
${RAY}
// Every group glows in its own faint color, like the gas stars are born in.
vec3 clouds(vec3 ray) {
  vec3 sum = vec3(0);
  for (int i = 0; i < uClouds; i++) {
    vec3 to = uCloud[i].xyz - uEye;
    float along = dot(to, ray);
    if (along < 0.0) continue;
    vec3 near = uEye + ray * along;
    float wide = abs(uCloud[i].w);
    float far = length(near - uCloud[i].xyz) / wide;
    if (far > 2.2) continue;
    vec3 q = near * 3.1 + float(i) * 7.3 + vec3(0.0, 0.0, uTime * 0.012);
    q += (vec3(noise(q * 1.3), noise(q * 1.3 + 9.0), noise(q * 1.3 + 21.0)) - 0.5) * 1.5;
    float puff = noise(q) * 0.5 + noise(q * 2.1 + 3.0) * 0.27 + noise(q * 4.4 + 5.0) * 0.15 + noise(q * 9.0) * 0.08;
    float wisp = pow(1.0 - abs(2.0 * noise(q * 1.7 + 13.0) - 1.0), 3.0);
    // Dark lanes of dust in front, and bright knots where stars are being made.
    float lane = smoothstep(0.5, 0.72, noise(q * 2.7 + 31.0)) * (0.5 + 0.5 * noise(q * 7.0 + 2.0));
    float knot = pow(noise(q * 3.4 + 17.0), 7.0) * 3.2;
    // Thin threads, like in the photos of real nebulas.
    float thread = pow(1.0 - abs(2.0 * noise(q * 4.3 + 23.0) - 1.0), 5.0) * 0.6 + pow(1.0 - abs(2.0 * noise(q * 9.5 + 47.0) - 1.0), 6.0) * 0.4;
    float body = exp(-far * far * 1.7) * (smoothstep(0.32, 0.78, puff) + (wisp + thread) * puff * 0.75 + knot) * (1.0 - 0.8 * lane);
    // The color leans to its neighbor in places, and the brightest parts glow whiter.
    vec3 tint = mix(uTint[i], uTint[i].brg * 0.55 + uTint[i] * 0.55, smoothstep(0.45, 0.75, noise(q * 1.1 + 61.0)) * 0.55);
    sum += (tint + dot(uTint[i], vec3(0.33)) * smoothstep(0.7, 1.7, body) * 0.7) * body;
  }
  return sum;
}
void main() {
  vec3 straight = rayAt(vAt);
  vec3 p = straight * 2.1 + vec3(3.7, 1.2, uTime * 0.006);
  // Bending the cloud by another cloud hides the grid the noise is made on.
  p += (vec3(noise(p * 1.9), noise(p * 1.9 + 17.0), noise(p * 1.9 + 31.0)) - 0.5) * 0.9;
  float wide = noise(p * 0.9 + 4.0);
  float sum = 0.0, share = 0.5;
  for (int i = 0; i < 6; i++) {
    sum += noise(p) * share;
    p = p * 2.17 + vec3(1.7, 9.2, 3.1);
    share *= 0.5;
  }
  float puff = smoothstep(0.4, 0.95, sum) * smoothstep(0.34, 0.8, wide);
  float torn = smoothstep(0.35, 0.65, noise(p * 0.35));
  vec3 light = vec3(0.13, 0.128, 0.138) * puff * (0.75 + 0.25 * torn) * (0.35 + 0.65 * uBorn);
  // The Milky Way: a faint band with dark lanes in it.
  float high = dot(straight, normalize(vec3(0.35, 0.86, -0.3)));
  float rough = noise(straight * 6.0 + 40.0) * 0.5 + noise(straight * 15.0) * 0.3 + noise(straight * 37.0) * 0.2;
  float lane = smoothstep(0.4, 0.6, rough);
  float core = pow(max(0.0, dot(straight, normalize(vec3(-0.8, 0.42, 0.27)))), 5.0);
  float dark = (high + (rough - 0.5) * 0.22) * 15.0;
  float rift = 1.0 - 0.85 * exp(-dark * dark) * smoothstep(0.38, 0.55, noise(straight * 4.0 + 70.0));
  light += mix(vec3(0.05, 0.056, 0.078), vec3(0.15, 0.105, 0.07), core) * exp(-high * high * mix(30.0, 15.0, core)) * (0.3 + 0.8 * lane) * rift * (0.4 + 0.6 * uBorn);
  light += clouds(straight) * smoothstep(0.55, 1.0, uBorn);
  // The flash that runs outward when everything is born.
  float miss = length(cross(uEye, straight));
  float front = (miss - uBorn * 2.6) * 7.0;
  light += vec3(1.0, 0.72, 0.42) * exp(-front * front) * 0.5 * pow(1.0 - uBorn, 1.4) * step(0.002, uBorn);
  color = vec4(light, 1);
}`

const POINT_VERTEX = `#version 300 es
layout(location = 0) in vec3 aAt;
layout(location = 1) in vec4 aLook;
layout(location = 2) in vec2 aMore;
${CAMERA}
uniform float uPixels;
uniform vec2 uSize;
uniform vec3 uSun;
out vec3 vLight;
out vec2 vCorner;
out float vGlow, vSpark, vWarm, vPixels;
out float vColor, vMark, vNumber;
void main() {
  vec3 to = aAt - uEye;
  float deep = dot(to, uAhead);
  float far = length(to);
  gl_Position = vec4(vec2(dot(to, uRight), dot(to, uUp)) / (max(deep, 0.001) * uLens) + uShift, 0, deep > 0.05 ? 1.0 : -1.0);
  float wide = aLook.x * uPixels / max(deep, 0.05);
  // A small square for each star. Real points would be simpler, but every graphics chip stops them at another size.
  vCorner = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2.0 - 1.0;
  gl_Position.xy += vCorner * clamp(wide, 2.0, max(640.0, uSize.y * 0.444)) / uSize;
  vPixels = wide;
  vColor = aMore.x;
  vMark = aMore.y;
  vNumber = float(gl_InstanceID % 997);
  vec3 sunward = normalize(uSun - aAt + 0.00001);
  vLight = vec3(dot(sunward, uRight), dot(sunward, uUp), -dot(sunward, uAhead));
  float miss = length(cross(uEye, to / far));
  float isBehind = step(length(uEye), far);
  float hidden = isBehind * (1.0 - smoothstep(${(SHADOW * 0.94).toFixed(4)}, ${(SHADOW * 1.06).toFixed(4)}, miss));
  // Farther stars are dimmer. One smaller than two pixels dims instead of shrinking.
  float depth = clamp(1.55 - 0.32 * (deep - length(uEye) + 1.0), 0.35, 1.5);
  vGlow = aLook.y * depth * (1.0 - hidden) * min(wide * wide / 4.0, 1.0);
  vSpark = aLook.z;
  vWarm = aLook.w;
}`

const POINT_FRAGMENT = `#version 300 es
precision highp float;
in float vGlow, vSpark, vWarm, vPixels;
in float vColor, vMark, vNumber;
in vec3 vLight;
in vec2 vCorner;
float vSeed;
uniform float uTime;
out vec4 color;
${NOISE}
const float PI = 3.14159265;

/** A small world: rock, gas, ice, sea or lava, lit from where its star is. */
vec4 planet(vec2 p) {
  const float WIDE = 0.4;
  float kind = hash(vec3(vSeed, 1.3, 7.1));
  float tilt = (hash(vec3(vSeed, 4.7, 2.2)) - 0.5) * 1.4;
  vec2 q = mat2(cos(tilt), -sin(tilt), sin(tilt), cos(tilt)) * p / WIDE;
  vec3 light = vLight;
  light.xy = mat2(cos(tilt), -sin(tilt), sin(tilt), cos(tilt)) * light.xy;
  float r = length(q);
  float soft = 2.4 / max(vPixels * WIDE, 1.0);
  float disc = smoothstep(1.0 + soft, 1.0 - soft, r);
  vec3 n = vec3(q, sqrt(max(0.0, 1.0 - r * r)));
  float turn = uTime * (0.12 + 0.2 * hash(vec3(vSeed, 9.0, 1.0)));
  vec3 s = vec3(n.x * cos(turn) + n.z * sin(turn), n.y, n.z * cos(turn) - n.x * sin(turn)) + vSeed;
  float land = noise(s * 2.6) * 0.55 + noise(s * 6.0) * 0.3 + noise(s * 14.0) * 0.15;
  vec3 skin;
  vec3 air = vec3(0.35, 0.5, 0.8);
  if (kind < 0.24) {
    skin = mix(vec3(0.32, 0.22, 0.17), vec3(0.85, 0.62, 0.44), land) * (0.7 + 0.5 * smoothstep(0.4, 0.62, noise(s * 8.5)));
    air = vec3(0.8, 0.5, 0.3);
  } else if (kind < 0.52) {
    float band = n.y * 7.0 + noise(s * vec3(1.6, 5.0, 1.6)) * 1.7;
    skin = mix(vec3(0.62, 0.42, 0.28), vec3(0.98, 0.87, 0.7), 0.5 + 0.5 * sin(band)) * (0.82 + 0.3 * noise(s * vec3(3.0, 16.0, 3.0)));
    if (kind > 0.4) skin = skin.bgr * vec3(0.8, 0.95, 1.1);
    air = skin;
  } else if (kind < 0.74) {
    float sea = smoothstep(0.5, 0.54, land);
    skin = mix(vec3(0.05, 0.17, 0.4), mix(vec3(0.2, 0.42, 0.18), vec3(0.6, 0.52, 0.36), smoothstep(0.56, 0.7, land)), sea);
    skin = mix(skin, vec3(1.0), smoothstep(0.72, 0.86, abs(n.y) + land * 0.12));
    skin = mix(skin, vec3(0.95), smoothstep(0.52, 0.72, noise(s * vec3(3.0, 5.5, 3.0) + uTime * 0.03)) * 0.8);
  } else if (kind < 0.9) {
    skin = mix(vec3(0.5, 0.68, 0.82), vec3(0.96, 0.99, 1.0), land) * (0.72 + 0.4 * smoothstep(0.02, 0.09, abs(noise(s * 4.4) - 0.5)));
    air = vec3(0.6, 0.85, 1.0);
  } else {
    skin = vec3(0.13, 0.09, 0.09) + land * 0.12;
    air = vec3(1.0, 0.35, 0.1);
  }
  float day = dot(n, light);
  vec3 color = skin * (smoothstep(-0.12, 0.85, day) * 1.25 + 0.035);
  if (kind >= 0.9) color += vec3(1.0, 0.33, 0.06) * pow(1.0 - abs(2.0 * noise(s * 3.6) - 1.0), 7.0) * 1.5;
  color += air * pow(1.0 - n.z, 3.0) * smoothstep(-0.35, 0.6, day) * 0.75;
  vec4 body = vec4(color * disc, disc);
  // The thin air around it, and for some a ring.
  body.rgb += air * exp(-max(r - 1.0, 0.0) * 13.0) * (1.0 - disc) * smoothstep(-0.5, 0.7, dot(normalize(vec3(q, 0.15)), light)) * 0.35;
  if (kind > 0.33 && kind < 0.5) {
    vec2 flat2 = vec2(q.x, q.y * 3.6);
    float far = length(flat2);
    float dust = smoothstep(1.35, 1.45, far) * smoothstep(2.3, 2.15, far) * (0.35 + 0.65 * noise(vec3(far * 17.0, vSeed, 0.0)));
    float front = q.y < 0.0 ? 1.0 : 1.0 - disc;
    float shade = 1.0 - 0.85 * smoothstep(1.15, 0.85, length(q - light.xy * dot(q, light.xy))) * step(dot(q, light.xy), 0.0);
    body = mix(body, vec4(vec3(0.85, 0.74, 0.58) * shade, 1.0), dust * front * 0.75);
  }
  return body;
}

/** A star seen from near: a boiling ball with flames around its edge. */
vec3 sun(vec2 p, vec3 tint) {
  const float WIDE = 0.27;
  float r = length(p) / WIDE;
  // A pale star would look like a stone from near, so it gets a real color: gold or blue.
  tint = mix(fract(vSeed * 0.5) < 0.25 ? vec3(0.42, 0.66, 1.0) : vec3(1.0, 0.66, 0.28), tint * tint, 0.3);
  vec3 hot = mix(tint, vec3(1.0, 0.96, 0.88), 0.5) * 1.5;
  vec3 cool = tint * vec3(1.0, 0.7, 0.55);
  if (r < 1.0) {
    vec3 n = vec3(p / WIDE, sqrt(1.0 - r * r));
    float turn = uTime * 0.06 + vSeed;
    n.xz = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * n.xz;
    vec3 q = n * 4.2 + vSeed;
    float boil = noise(q + vec3(0, 0, uTime * 0.12)) * 0.5 + noise(q * 2.7 - uTime * 0.09) * 0.3 + noise(q * 6.9 + uTime * 0.16) * 0.2;
    // Small bright cells with dark seams, a few spots with a soft edge, and glowing threads.
    float cells = 1.0 - abs(2.0 * noise(q * 5.2 + boil * 1.5 + uTime * 0.05) - 1.0);
    float seams = 0.72 + 0.5 * smoothstep(0.15, 0.8, cells);
    float patchy = noise(n * 2.6 + vSeed * 1.7) + (boil - 0.5) * 0.12;
    float spots = 0.45 + 0.35 * smoothstep(0.2, 0.25, patchy) + 0.2 * smoothstep(0.26, 0.33, patchy);
    float thread = pow(1.0 - abs(2.0 * noise(q * 1.3 + boil * 2.0 + 5.0) - 1.0), 14.0);
    float deep = sqrt(1.0 - r * r);
    vec3 face = mix(cool * 0.8, hot, smoothstep(0.2, 0.62, boil)) * (0.7 + 0.8 * boil) * seams * spots + hot * thread * 0.55;
    return face * mix(vec3(0.62, 0.4, 0.27), vec3(1.0), pow(deep, 0.55)) + tint * pow(1.0 - deep, 3.0) * 0.8;
  }
  float angle = atan(p.y, p.x);
  vec3 around = vec3(cos(angle), sin(angle), 0.0) * 2.6 + vSeed;
  float flame = noise(around + vec3(0, 0, r * 0.9 - uTime * 0.22)) * 0.6 + noise(around * 2.8 + vec3(0, 0, r * 1.6 - uTime * 0.35)) * 0.4;
  // Loops of fire that stand on the edge, and long thin rays.
  float arcs = 0.0;
  for (int i = 0; i < 4; i++) {
    float at = hash(vec3(vSeed, float(i), 3.0)) * 2.0 * PI + uTime * 0.02;
    float size = 0.09 + 0.13 * hash(vec3(vSeed, float(i), 8.0)) * (0.75 + 0.25 * sin(uTime * 0.25 + float(i) * 2.0));
    vec2 foot = p / WIDE - vec2(cos(at), sin(at));
    float loop = abs(length(foot) - size + (flame - 0.5) * 0.05);
    arcs += smoothstep(0.045, 0.0, loop) * (0.5 + flame);
  }
  float rays = pow(noise(vec3(cos(angle), sin(angle), 0.0) * 7.0 + vSeed + uTime * 0.03), 2.5);
  float fade = r - 1.0;
  return tint * (exp(-fade * 5.5) * 0.85 + exp(-fade * 1.7) * pow(flame, 1.6) * 0.75 + exp(-fade * 1.3) * rays * 0.45) * smoothstep(1.0 / WIDE, 2.2, r) + mix(tint, vec3(1.0, 0.5, 0.25), 0.55) * arcs * 0.8;
}

void main() {
  vSeed = floor(vNumber + 0.5);
  vec2 p = vec2(vCorner.x, -vCorner.y);
  float d = dot(p, p);
  float edge = smoothstep(1.0, 0.55, d);
  float light = exp(-d * 30.0) * 1.5 + exp(-d * 5.5) * 0.14 * edge;
  vec2 q = abs(p);
  light += vSpark * edge * (exp(-q.y * 26.0 - q.x * 4.2) + exp(-q.x * 26.0 - q.y * 4.2)) * 0.45;
  vec3 tint = mix(vec3(0.93, 0.96, 1.0), vColor > 0.0 ? vec3(0.62, 0.78, 1.0) : vec3(1.0, 0.86, 0.62), abs(vColor));
  tint = mix(tint, vec3(1.0, 0.62, 0.3), vWarm);
  if (vMark > 2.5 && vMark < 3.5) {
    float close = smoothstep(9.0, 20.0, vPixels);
    color = mix(vec4(tint * light * vGlow, 0), planet(vec2(p.x, -p.y)), close);
    return;
  }
  if (vMark > 1.5 && vMark < 2.5) {
    // A galaxy like ours, far away and seen at an angle.
    float lean = vSeed * 1.7;
    vec2 g = mat2(cos(lean), -sin(lean), sin(lean), cos(lean)) * p * vec2(1.0, 1.6 + fract(vSeed * 0.37) * 1.8);
    float r = length(g);
    float arms = 0.5 + 0.5 * cos(2.0 * atan(g.y, g.x + 0.00001) - 9.0 * sqrt(r) + vSeed);
    color = vec4(tint * vGlow * (exp(-r * 13.0) * 1.4 + exp(-r * 4.2) * (0.18 + 0.82 * arms * arms) * 0.5) * edge, 0);
    return;
  }
  vec3 shine = tint * light;
  float near = smoothstep(46.0, 120.0, vPixels) * step(0.001, vSpark);
  if (near > 0.0) shine = mix(shine, sun(p, tint) + tint * vSpark * edge * (exp(-q.y * 60.0 - q.x * 3.4) + exp(-q.x * 60.0 - q.y * 3.4)) * 0.16, near);
  float r = sqrt(d);
  float thin = max(0.03, 2.2 / max(vPixels, 1.0));
  if (vMark > 3.5) {
    // A ring that runs outward, again and again: this one waits for an answer.
    float wave = fract(uTime * 0.28 + vSeed * 0.137);
    shine += vec3(1.0, 0.55, 0.22) * smoothstep(thin, 0.0, abs(r - 0.25 - wave * 0.7)) * pow(1.0 - wave, 1.5) * 0.75;
  } else if (vMark > 0.5) {
    // Claude is working on this one now.
    float turn = fract(atan(p.y, p.x + 0.00001) / (2.0 * PI) - uTime * 0.55);
    shine += vec3(0.45, 1.0, 0.78) * smoothstep(thin, 0.0, abs(r - 0.66)) * pow(turn, 2.5) * 1.3;
  }
  // Near suns all get the same light, or the brightest ones would show no surface.
  color = vec4(shine * mix(vGlow, min(vGlow, 0.8), near), near * smoothstep(0.275, 0.262, r));
}`

const LINE_VERTEX = `#version 300 es
layout(location = 0) in vec3 aAt;
layout(location = 1) in float aGlow;
layout(location = 2) in float aAlong;
${CAMERA}
out float vGlow, vAlong;
out vec3 vTo;
void main() {
  vAlong = aAlong;
  vec3 to = aAt - uEye;
  vTo = to;
  float deep = dot(to, uAhead);
  gl_Position = vec4(vec2(dot(to, uRight), dot(to, uUp)) / uLens + uShift * deep, 0, deep);
  vGlow = aGlow;
}`

const LINE_FRAGMENT = `#version 300 es
precision highp float;
in float vGlow, vAlong;
in vec3 vTo;
uniform float uTime, uDense;
uniform vec3 uEye;
out vec4 color;
void main() {
  // A spark of light runs along every link, now and then.
  float spark = vAlong < 0.0 ? 0.0 : pow(fract(vAlong - uTime * 0.09), 34.0);
  color = vec4(vec3(0.86, 0.9, 1.0) * vGlow + vec3(1.0, 0.82, 0.6) * spark * min(vGlow * 5.0, 1.1), 1);
  // No line crosses the hole. On a sharp screen a line is thinner, so it gets brighter.
  color.rgb *= uDense * smoothstep(${(SHADOW * 1.1).toFixed(4)}, ${(SHADOW * 2.4).toFixed(4)}, length(cross(uEye, normalize(vTo))));
}`

const COMET_VERTEX = `#version 300 es
layout(location = 0) in vec3 aSide;
layout(location = 1) in vec3 aFront;
layout(location = 2) in vec4 aTrip;
${CAMERA}
uniform float uTime, uBorn, uDense;
uniform vec2 uSize;
out float vGlow, vEdge;
vec2 place(float angle, out float deep) {
  vec3 to = (aSide * cos(angle) + aFront * sin(angle)) * aTrip.x - uEye;
  deep = dot(to, uAhead);
  return vec2(dot(to, uRight), dot(to, uUp)) / (max(deep, 0.02) * uLens) + uShift;
}
void main() {
  float t = float(gl_VertexID / 2) / ${(TAIL - 1).toFixed(1)};
  float which = float(gl_VertexID % 2) * 2.0 - 1.0;
  float angle = aTrip.z + uTime * aTrip.y - t * aTrip.w * sign(aTrip.y);
  float deep, other;
  vec2 here = place(angle, deep);
  vec2 there = place(angle - 0.01, other);
  vec2 way = normalize((there - here) * uSize + 0.0001);
  vec2 out2 = vec2(-way.y, way.x) * which * 1.6 * uDense / uSize * 2.0;
  gl_Position = vec4(here + out2, 0, deep > 0.05 ? 1.0 : -1.0);
  vGlow = pow(1.0 - t, 1.5) * 0.62 * uBorn;
  vEdge = which;
}`

const COMET_FRAGMENT = `#version 300 es
precision highp float;
in float vGlow, vEdge;
out vec4 color;
void main() { color = vec4(vec3(0.9, 0.93, 1.0) * vGlow * exp(-vEdge * vEdge * 3.2), 1); }`

const COPY_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
out vec4 color;
uniform sampler2D uImage;
void main() { color = texture(uImage, vAt); }`

/** The far sky: the smoke, and over it thousands of small stars, thickest along the Milky Way. */
const SKY_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
out vec4 color;
${CAMERA}
uniform sampler2D uImage;
uniform float uBorn, uTime;
${NOISE}
${RAY}
vec3 dust(vec3 ray, float many, float share) {
  vec3 p = ray * many;
  vec3 cell = floor(p);
  float luck = hash(cell + 3.0);
  if (luck > share) return vec3(0);
  vec3 off = vec3(hash(cell + 11.0), hash(cell + 23.0), hash(cell + 37.0)) * 0.6 - 0.3;
  float far = length(fract(p) - 0.5 - off);
  float kind = hash(cell + 51.0);
  float shine = smoothstep(0.24, 0.0, far) * (0.25 + 0.75 * pow(kind, 5.0));
  shine *= 0.8 + 0.2 * sin(uTime * (0.6 + 2.0 * kind) + luck * 900.0);
  return mix(vec3(1.0, 0.82, 0.62), vec3(0.68, 0.81, 1.0), hash(cell + 71.0)) * shine;
}
void main() {
  vec3 ray = rayAt(vAt);
  float high = dot(ray, normalize(vec3(0.35, 0.86, -0.3)));
  float band = exp(-high * high * 22.0);
  vec3 stars = dust(ray, 150.0, 0.02 + 0.13 * band) * 0.5 + dust(ray, 70.0, 0.012 + 0.012 * band) * 0.95;
  color = vec4(texture(uImage, vAt).rgb + stars * (0.2 + 0.8 * uBorn), 1);
}`

const BLUR_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
out vec4 color;
uniform sampler2D uImage;
uniform vec2 uStep;
void main() {
  vec3 sum = texture(uImage, vAt).rgb * 0.1964;
  sum += (texture(uImage, vAt + uStep * 1.411).rgb + texture(uImage, vAt - uStep * 1.411).rgb) * 0.2969;
  sum += (texture(uImage, vAt + uStep * 3.294).rgb + texture(uImage, vAt - uStep * 3.294).rgb) * 0.0945;
  sum += (texture(uImage, vAt + uStep * 5.176).rgb + texture(uImage, vAt - uStep * 5.176).rgb) * 0.0104;
  color = vec4(sum, 1);
}`

const FINAL_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
out vec4 color;
uniform sampler2D uImage, uNear, uWide;
uniform float uTime;
void main() {
  vec3 light = texture(uImage, vAt).rgb + texture(uNear, vAt).rgb * 0.42 + texture(uWide, vAt).rgb * 0.5;
  vec2 p = vAt - 0.5;
  light *= 1.0 - 0.75 * dot(p, p);
  light = 1.0 - exp(-light * 1.56);
  // Deeper blacks and a bit more color, like a graded film.
  light = mix(light, light * light * (3.0 - 2.0 * light), 0.3);
  light = max(mix(vec3(dot(light, vec3(0.26, 0.6, 0.14))), light, 1.16), 0.0);
  float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
  color = vec4(light + (grain - 0.5) * 0.009, 1);
}`

/** A chance that comes out the same each time for the same seed. */
export function chance(seed) {
  let state = seed >>> 0 || 1
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const normal = v => {
  const long = Math.hypot(...v) || 1
  return v.map(n => n / long)
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** The hole's disk turns around this. */
const AXIS = normal([0.12, 0.99, 0.045])

/** Dust: a slow swirl around the hole, and far stars that never move. `stir` moves the swirl. */
export function makeDust() {
  const axisA = normal(cross(AXIS, [0, 0, 1]))
  const axisB = cross(AXIS, axisA)
  const next = chance(5)
  const grains = Array.from({ length: SWIRL }, () => {
    const far = HOLE * (5.5 + 11 * Math.pow(next(), 0.8))
    return { far, start: next() * 6.283, high: (next() - 0.5) * far * 1.5, speed: 0.011 * Math.pow(far, -1.2), glow: 0.16 + next() * 0.5 }
  })
  const data = new Float32Array((SWIRL + FAR + SPIRALS) * STAR)
  for (let i = 0; i < FAR; i += 1) {
    const at = normal([next() - 0.5, next() - 0.5, next() - 0.5])
    const far = 1.1 + next() * 5
    const isBright = next() > 0.97
    const color = next() < 0.6 ? next() * 0.7 : -next()
    data.set([at[0] * far, at[1] * far, at[2] * far, isBright ? 0.03 : 0.006 + next() * 0.008, isBright ? 0.55 : 0.08 + next() * 0.32, 0, 0, color, 0], (SWIRL + i) * STAR)
  }
  for (let i = 0; i < SPIRALS; i += 1) {
    const at = normal([next() - 0.5, next() - 0.5, next() - 0.5])
    const far = 9 + next() * 5
    data.set([at[0] * far, at[1] * far, at[2] * far, 0.16 + next() * next() * 0.5, 0.3 + next() * 0.3, 0, 0, next() * 1.6 - 0.9, SPIRAL], (SWIRL + FAR + i) * STAR)
  }

  function stir(time, born) {
    grains.forEach((grain, i) => {
      const angle = grain.start + time * grain.speed
      const [c, s] = [Math.cos(angle) * grain.far, Math.sin(angle) * grain.far]
      const at = i * STAR
      for (let k = 0; k < 3; k += 1) data[at + k] = axisA[k] * c + axisB[k] * s + AXIS[k] * grain.high
      data[at + 3] = 0.0078
      data[at + 4] = grain.glow * born
      data[at + 6] = Math.max(0, 1 - (grain.far / HOLE - 5.5) / 6)
    })
  }

  return { data, count: SWIRL + FAR + SPIRALS, stir }
}

export function makeComets() {
  const next = chance(77)
  return Array.from({ length: COMETS }, () => {
    const tilt = normal([(next() - 0.5) * 1.1, (next() - 0.5) * 1.1, 1])
    const side = normal(cross(tilt, [0.3, 1, 0.1]))
    const speed = (0.05 + next() * 0.07) * (next() < 0.75 ? 1 : -1)
    return { side, front: cross(tilt, side), far: 1.22 + next() * 0.62, speed, start: next() * 6.283, tail: 0.7 + next() * 1.1 }
  })
}

/** About a 14 inch MacBook. A bigger sharp screen gets the same number, spread over it. */
const MOST_PIXELS = 6e6

export function createScene(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' })
  if (gl === null || (gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float')) === null) {
    throw new Error('no graphics chip')
  }
  // Without a driver the processor paints everything itself, and that takes far too long for this scene.
  const chip = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)
  if (/swiftshader|basic render|llvmpipe|software/i.test(chip)) throw new Error('no graphics chip')

  function compile(type, source) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader')
    return shader
  }

  function makeProgram(vertex, fragment) {
    const program = gl.createProgram()
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex))
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link')
    const at = {}
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i += 1) {
      const { name } = gl.getActiveUniform(program, i)
      at[name] = gl.getUniformLocation(program, name)
    }
    return { program, at }
  }

  const programs = {
    hole: makeProgram(SCREEN_VERTEX, HOLE_FRAGMENT),
    smoke: makeProgram(SCREEN_VERTEX, SMOKE_FRAGMENT),
    points: makeProgram(POINT_VERTEX, POINT_FRAGMENT),
    lines: makeProgram(LINE_VERTEX, LINE_FRAGMENT),
    comets: makeProgram(COMET_VERTEX, COMET_FRAGMENT),
    copy: makeProgram(SCREEN_VERTEX, COPY_FRAGMENT),
    sky: makeProgram(SCREEN_VERTEX, SKY_FRAGMENT),
    blur: makeProgram(SCREEN_VERTEX, BLUR_FRAGMENT),
    final: makeProgram(SCREEN_VERTEX, FINAL_FRAGMENT),
  }

  function makeStream(layout, divisor = 0) {
    const vao = gl.createVertexArray()
    const buffer = gl.createBuffer()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    const stride = layout.reduce((sum, n) => sum + n, 0) * 4
    let offset = 0
    layout.forEach((count, i) => {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, count, gl.FLOAT, false, stride, offset)
      if (divisor > 0) gl.vertexAttribDivisor(i, divisor)
      offset += count * 4
    })
    gl.bindVertexArray(null)
    return { vao, buffer }
  }

  const empty = gl.createVertexArray()
  const nodes = makeStream([3, 4, 2], 1)
  const dust = makeStream([3, 4, 2], 1)
  const lines = makeStream([3, 1, 1])
  const comets = makeStream([3, 3, 4], 1)

  const trails = makeComets()
  gl.bindBuffer(gl.ARRAY_BUFFER, comets.buffer)
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array(trails.flatMap(c => [...c.side, ...c.front, c.far, c.speed, c.start, c.tail])),
    gl.STATIC_DRAW,
  )

  const axis = AXIS
  const { data: dustData, stir: stirDust } = makeDust()

  // ---- drawing surfaces
  let targets = null
  let quality = 1
  function makeTarget(width, height, samples = 0) {
    const frame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    if (samples > 0) {
      const store = gl.createRenderbuffer()
      gl.bindRenderbuffer(gl.RENDERBUFFER, store)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, width, height)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, store)
      return { frame, width, height, free: () => (gl.deleteFramebuffer(frame), gl.deleteRenderbuffer(store)) }
    }
    const image = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, image)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, width, height)
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
    for (const way of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, way, gl.LINEAR)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image, 0)
    return { frame, image, width, height, free: () => (gl.deleteFramebuffer(frame), gl.deleteTexture(image)) }
  }

  function resize() {
    const most = Math.sqrt(MOST_PIXELS / Math.max(1, canvas.clientWidth * canvas.clientHeight))
    const dense = Math.min(window.devicePixelRatio || 1, 2, most) * quality
    const width = Math.max(2, Math.round(canvas.clientWidth * dense))
    const height = Math.max(2, Math.round(canvas.clientHeight * dense))
    if (targets !== null && canvas.width === width && canvas.height === height) return
    canvas.width = width
    canvas.height = height
    Object.values(targets ?? {}).forEach(target => target.free())
    const part = n => [Math.max(2, Math.ceil(width / n)), Math.max(2, Math.ceil(height / n))]
    const samples = Math.min(4, gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)[0] ?? 0)
    // Glow and gas have no fine lines, so a very sharp screen gets as many pixels of them as a normal one, and the same look.
    const extra = Math.max(1, height / 1440)
    targets = {
      main: makeTarget(width, height, Math.max(samples, 1)),
      flat: makeTarget(width, height),
      hole: makeTarget(...part(extra)),
      smoke: makeTarget(...part(2 * extra)),
      near: makeTarget(...part(4 * extra)),
      nearB: makeTarget(...part(4 * extra)),
      wide: makeTarget(...part(14 * extra)),
      wideB: makeTarget(...part(14 * extra)),
    }
  }

  const aim = target => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.frame ?? null)
    gl.viewport(0, 0, target?.width ?? canvas.width, target?.height ?? canvas.height)
  }

  function use(name, camera) {
    const { program, at } = programs[name]
    gl.useProgram(program)
    if (camera !== undefined) {
      gl.uniform3fv(at.uEye, camera.eye)
      gl.uniform3fv(at.uRight, camera.right)
      gl.uniform3fv(at.uUp, camera.up)
      gl.uniform3fv(at.uAhead, camera.ahead)
      gl.uniform2fv(at.uLens, camera.lens)
      gl.uniform2fv(at.uShift, camera.shift)
    }
    return at
  }

  function fill(at, images = {}) {
    Object.entries(images).forEach(([name, image], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, image)
      gl.uniform1i(at[name], unit)
    })
    gl.bindVertexArray(empty)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  function blur(from, spare, to) {
    aim(spare)
    let at = use('blur')
    gl.uniform2f(at.uStep, 1 / spare.width, 0)
    fill(at, { uImage: from.image })
    aim(to)
    at = use('blur')
    gl.uniform2f(at.uStep, 0, 1 / to.height)
    fill(at, { uImage: spare.image })
  }

  function drawStream(stream, data, count, isStars = true) {
    gl.bindVertexArray(stream.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, stream.buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW)
    if (isStars) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count)
    else gl.drawArrays(gl.LINES, 0, count)
  }

  /** Where the light trails' bright ends are now. */
  function heads(time) {
    return trails.map(({ side, front, far, speed, start }) => {
      const angle = start + time * speed
      return side.map((n, k) => (n * Math.cos(angle) + front[k] * Math.sin(angle)) * far)
    })
  }

  /**
   * Draws one frame. `points` holds STAR numbers for each star, `edges` END numbers for each
   * end of a line. `clouds` are the glowing places: { at, wide, tint }. `sun` is
   * where the light on the planets comes from. `calm` goes from 1, the hole
   * at its brightest, down to 0, when something else should be looked at.
   */
  function draw({ camera, time, born, calm, sun = [0, 0, 0], clouds = [], points, pointCount, edges, edgeCount }) {
    resize()
    gl.disable(gl.BLEND)

    aim(targets.smoke)
    let at = use('smoke', camera)
    gl.uniform1f(at.uTime, time)
    gl.uniform1f(at.uBorn, born)
    const shown = clouds.slice(0, MAX_CLOUDS)
    gl.uniform1i(at.uClouds, shown.length)
    if (shown.length > 0) {
      gl.uniform4fv(at['uCloud[0]'], shown.flatMap(cloud => [...cloud.at, cloud.wide]))
      gl.uniform3fv(at['uTint[0]'], shown.flatMap(cloud => cloud.tint))
    }
    fill(at)

    aim(targets.hole)
    at = use('hole', camera)
    gl.uniform3fv(at.uAxis, axis)
    gl.uniform1f(at.uTime, time)
    // Seen from above, the whole disk faces you at once and would blind.
    const above = Math.abs(normal(camera.eye).reduce((sum, n, k) => sum + n * axis[k], 0))
    gl.uniform1f(at.uBright, (1 - 0.72 * Math.min(1, above * 1.35)) * (0.3 + 0.7 * calm))
    gl.uniform1f(at.uBorn, born)
    fill(at, { uSmoke: targets.smoke.image })

    aim(targets.main)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    at = use('sky', camera)
    gl.uniform1f(at.uTime, time)
    gl.uniform1f(at.uBorn, born)
    fill(at, { uImage: targets.smoke.image })
    // The hole hides the smoke behind it, then adds its own light.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    fill(use('copy'), { uImage: targets.hole.image })
    gl.blendFunc(gl.ONE, gl.ONE)

    const scale = canvas.height / 2 / camera.lens[1]
    const sharp = Math.max(1, canvas.height / Math.max(1, canvas.clientHeight))
    stirDust(time, born)
    at = use('points', camera)
    gl.uniform1f(at.uPixels, scale)
    gl.uniform1f(at.uTime, time)
    gl.uniform2f(at.uSize, canvas.width, canvas.height)
    drawStream(dust, dustData, SWIRL + FAR + SPIRALS)

    at = use('lines', camera)
    gl.uniform1f(at.uTime, time)
    gl.uniform1f(at.uDense, sharp)
    drawStream(lines, edges.subarray(0, edgeCount * END), edgeCount, false)

    at = use('comets', camera)
    gl.uniform1f(at.uTime, time)
    gl.uniform1f(at.uBorn, born)
    gl.uniform1f(at.uDense, sharp)
    gl.uniform2f(at.uSize, canvas.width, canvas.height)
    gl.bindVertexArray(comets.vao)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, TAIL * 2, COMETS)

    at = use('points', camera)
    gl.uniform1f(at.uPixels, scale)
    gl.uniform1f(at.uTime, time)
    gl.uniform2f(at.uSize, canvas.width, canvas.height)
    gl.uniform3fv(at.uSun, sun)
    // Planets and near suns cover what is behind them. Everything else only adds light.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    drawStream(nodes, points.subarray(0, pointCount * STAR), pointCount)
    gl.disable(gl.BLEND)

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, targets.main.frame)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, targets.flat.frame)
    gl.blitFramebuffer(0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height, gl.COLOR_BUFFER_BIT, gl.NEAREST)

    blur(targets.flat, targets.nearB, targets.near)
    blur(targets.near, targets.wideB, targets.wide)

    aim(null)
    at = use('final')
    gl.uniform1f(at.uTime, time)
    fill(at, { uImage: targets.flat.image, uNear: targets.near.image, uWide: targets.wide.image })
  }

  return {
    draw,
    heads,
    /** Draws with fewer pixels on a slow PC. 1 is full. */
    setQuality: next => {
      quality = next
    },
  }
}
