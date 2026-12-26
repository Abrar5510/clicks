// The room you cannot see until you click. The photo stays black; a wavefront leaves you and
// lights each surface at the moment sound would reach it. Real distances, slowed down to be seen.
const WAVE_SPEED = 3.5; // metres a second on screen
const VERTEX = `#version 300 es
in vec2 corner; out vec2 at; void main() { at = corner; gl_Position = vec4(corner, 0., 1.); }`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 at; out vec4 color;
uniform sampler2D photo, depth;
uniform vec2 lens, spot;
uniform vec3 mark;
uniform float heading, wave, lights, ready;
const float PI = 3.14159265, FAR = 14.;
vec2 where(vec3 p) { return vec2(atan(p.x, p.y) / (2. * PI), .5 - asin(clamp(p.z / max(length(p), 1e-4), -1., 1.)) / PI); }
float beyond(vec3 p) { return length(p) - texture(depth, where(p)).r * 12.; }
void main() {
  vec3 look = normalize(vec3(at.x * lens.x, 1., at.y * lens.y));
  float c = cos(heading), s = sin(heading);
  vec3 ray = vec3(look.x * c + look.y * s, look.y * c - look.x * s, look.z);
  vec3 from = vec3(spot, 0.);
  float near = 0., far = FAR;
  for (int i = 1; i <= 40; i++) { // walk until behind a surface
    float t = FAR * pow(float(i) / 40., 1.4);
    if (beyond(from + ray * t) > 0.) { far = t; break; }
    near = t;
  }
  for (int i = 0; i < 6; i++) { float mid = .5 * (near + far); if (beyond(from + ray * mid) > 0.) far = mid; else near = mid; }
  vec3 seen = texture(photo, where(from + ray * far)).rgb;
  float light = dot(seen, vec3(.3, .59, .11));
  float behind = wave - far;                       // metres since the wave passed here
  float glow = wave < 0. ? 0. : smoothstep(-.12, .25, behind) * exp(-max(behind, 0.) * .5);
  float front = wave < 0. ? 0. : exp(-behind * behind * 9.);
  vec3 ink = vec3(.102, .063, .188), paving = vec3(1., .776, .161);
  vec3 dark = ink * (.75 + .25 * at.y);
  vec3 sonar = mix(dark, mix(ink * 2.2, paving, smoothstep(.12, .95, light)), glow) + paving * front * .4 * (.25 + light);
  color = vec4(mix(sonar, seen, lights) * ready + dark * (1. - ready), 1.);
  if (mark.z > 0.) { // the way through: a door frame, and tactile paving on the floor leading to it
    float off = mod(atan(ray.x, ray.y) - mark.x + PI, 2. * PI) - PI;
    float up = ray.z / length(ray.xy) * mark.z, side = abs(off) * mark.z, half_ = mark.y * mark.z;
    float frame = step(side, half_) * step(-1.5, up) * step(up, .6);
    float inner = step(side, half_ - .07) * step(up, .53);
    color.rgb = mix(color.rgb, paving, frame * mix(1., .16, inner));
    float reach = 1.5 / max(-ray.z, 1e-3);
    vec2 foot = ray.xy * reach, way = vec2(sin(mark.x), cos(mark.x));
    vec2 path = vec2(dot(foot, way), foot.x * way.y - foot.y * way.x);
    if (ray.z < 0. && path.x > .3 && path.x < mark.z && abs(path.y) < .3 && reach < far + .5) {
      float edge = fwidth(path.x) * 8., dome = 1. - smoothstep(.27, .33 + edge, length(fract(path / .12) - .5));
      color.rgb = mix(color.rgb, mix(paving, ink, .22 * dome), .92);
    }
  }
}`;

export function openScene(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false });
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  if (!gl) return { show() {}, face() {}, click() {}, lights() {}, mark() {}, spot() {}, idle() {} }; // sound still works
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program); gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(gl.getAttribLocation(program, 'corner'));
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'corner'), 2, gl.FLOAT, false, 0, 0);
  const uniform = name => gl.getUniformLocation(program, name);
  const u = Object.fromEntries(['photo', 'depth', 'lens', 'spot', 'mark', 'heading', 'wave', 'lights', 'ready'].map(n => [n, uniform(n)]));
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); // depth values must arrive untouched
  const texture = unit => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return picture => { gl.activeTexture(gl.TEXTURE0 + unit); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture); };
  };
  const setPhoto = texture(0), setDepth = texture(1);
  gl.uniform1i(u.photo, 0); gl.uniform1i(u.depth, 1);

  const now = { heading: 0, goal: 0, lights: 0, lightsGoal: 0, spot: [0, 0], mark: [0, 0, 0], clicked: -1, ready: 0, idle: false };
  let frame = 0, last = 0, sharpness = Math.min(devicePixelRatio || 1, 1.5), slow = 0;
  const wake = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(draw); } };
  function draw(time) {
    frame = 0;
    const took = time - last, dt = Math.min(0.05, Math.max(0, took / 1000)); last = time;
    slow = took > 40 ? slow + 1 : Math.max(0, slow - 1);           // a weak graphics chip: draw fewer pixels
    if (slow > 6 && sharpness > 0.3) { sharpness *= 0.7; slow = 0; }
    const ease = calm.matches ? 1 : 1 - Math.exp(-dt * 12);
    const turn = ((now.goal - now.heading + 540) % 360 + 360) % 360 - 180;
    now.heading += turn * ease;
    now.lights += (now.lightsGoal - now.lights) * (calm.matches ? 1 : 1 - Math.exp(-dt * 5));
    if (now.idle && !calm.matches && (now.clicked < 0 || time - now.clicked > 5200)) now.clicked = time;
    const wave = now.clicked < 0 ? -1 : Math.max(0, time - now.clicked) / 1000 * WAVE_SPEED;
    const w = Math.max(1, Math.round(canvas.clientWidth * sharpness)), h = Math.max(1, Math.round(canvas.clientHeight * sharpness));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    const long = Math.tan(42 * Math.PI / 180), lens = w > h ? [long, long * h / w] : [long * w / h, long];
    gl.uniform2f(u.lens, ...lens); gl.uniform2f(u.spot, ...now.spot); gl.uniform3f(u.mark, ...now.mark);
    gl.uniform1f(u.heading, now.heading * Math.PI / 180); gl.uniform1f(u.wave, wave);
    gl.uniform1f(u.lights, now.lights); gl.uniform1f(u.ready, now.ready);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const moving = Math.abs(turn) > 0.05 || Math.abs(now.lightsGoal - now.lights) > 0.004 || (wave >= 0 && wave < 24) || (now.idle && !calm.matches);
    if (moving) wake();
  }
  new ResizeObserver(wake).observe(canvas);
  canvas.addEventListener('webglcontextlost', e => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  const change = part => { Object.assign(now, part); wake(); };
  return {
    show(photo, depth) { setPhoto(photo); setDepth(depth); change({ ready: 1, clicked: -1, mark: [0, 0, 0] }); },
    face(heading, jump = false) { change({ goal: heading, ...(jump && { heading }) }); },
    click() { change({ clicked: performance.now() }); },
    lights(on) { change({ lightsGoal: +on }); },
    mark(opening) {
      const away = opening && Math.hypot(opening.posts[0].x + opening.posts[1].x, opening.posts[0].y + opening.posts[1].y) / 2;
      change({ mark: opening ? [opening.az * Math.PI / 180, opening.angle / 2 * Math.PI / 180, away] : [0, 0, 0] });
    },
    spot({ x, y }) { change({ spot: [x, y] }); },
    idle(on) { change({ idle: on, clicked: -1 }); },
  };
}
