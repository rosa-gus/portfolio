const FADE_IN_MS = 120;
const FADE_OUT_MS = 200;
const MIN_RADIUS_PX = 115;
const MAX_RADIUS_PX = 255;
const RADIUS_FRACTION = 0.29;

const vertexSource = `#version 300 es
  void main() {
    const vec2 corners[3] = vec2[3](vec2(-1, -1), vec2(3, -1), vec2(-1, 3));
    gl_Position = vec4(corners[gl_VertexID], 0, 1);
  }
`;

const fragmentSource = `#version 300 es
  precision highp float;
  uniform sampler2D frames;
  uniform vec2 viewport;
  uniform vec2 center;
  uniform float radius;
  uniform float strength;
  out vec4 color;

  const float EXPOSURE_GAIN = 0.22;
  const float RIM_BRIGHTNESS = 0.34;

  void main() {
    vec2 point = vec2(gl_FragCoord.x, viewport.y - gl_FragCoord.y);
    vec2 packedSize = vec2(textureSize(frames, 0));
    vec2 frameSize = packedSize * vec2(0.5, 1);
    float scale = max(viewport.x / frameSize.x, viewport.y / frameSize.y);
    vec2 gap = viewport - frameSize * scale;
    vec2 uv = (point - gap * vec2(0.5, 1)) / (frameSize * scale);
    // Keep linear sampling inside each half at the join.
    float inset = 0.5 / packedSize.x;
    vec2 left = vec2(clamp(uv.x * 0.5, inset, 0.5 - inset), uv.y);
    vec3 treated = texture(frames, left).rgb;
    float distanceFromLight = distance(point, center) / radius;
    if (strength == 0.0 || distanceFromLight >= 1.0) {
      color = vec4(treated, 1);
      return;
    }

    float clean = texture(frames, left + vec2(0.5, 0)).r;
    float reticle = treated.r;
    float remaining = smoothstep(0.44, 0.73, distanceFromLight);
    float difference = clean - reticle;
    // The smooth upper fog exposes the edge of the beam more than the textured water does.
    float fog = (1.0 - smoothstep(0.43, 0.57, uv.y))
      * (1.0 - smoothstep(2.0 / 255.0, 12.0 / 255.0, abs(difference)));
    float innerLight = 1.0 - smoothstep(0.08, 0.83, distanceFromLight);
    float fogLight = 0.65 * (1.0 - smoothstep(0.02, 1.0, distanceFromLight));
    float cleanBase = clean + fog * max(-difference, 0.0);
    float litClean = min(cleanBase * (1.0 + EXPOSURE_GAIN * mix(innerLight, fogLight, fog)), 1.0);
    float base = mix(litClean, reticle, remaining);
    float pigment = smoothstep(3.0 / 255.0, 21.0 / 255.0, difference);
    float rim = remaining * (1.0 - smoothstep(0.65, 1.0, distanceFromLight));
    float lit = mix(base, 1.0, RIM_BRIGHTNESS * pigment * rim);
    color = vec4(mix(treated, vec3(lit), strength), 1);
  }
`;

function makeProgram(gl: WebGL2RenderingContext) {
  const vertex = gl.createShader(gl.VERTEX_SHADER);
  const fragment = gl.createShader(gl.FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.shaderSource(vertex, vertexSource);
  gl.shaderSource(fragment, fragmentSource);
  gl.compileShader(vertex);
  gl.compileShader(fragment);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  gl.deleteProgram(program);
  return null;
}

export function createNotFoundLight(
  page: HTMLElement,
  posterVideo: HTMLVideoElement,
  reducedMotion: MediaQueryList,
  fallback: () => void,
) {
  const canvas = page.querySelector<HTMLCanvasElement>("[data-not-found-light]");
  const source = canvas?.dataset.notFoundLight;
  if (!canvas || !source || !window.matchMedia("(any-pointer: fine)").matches) return null;
  const video = document.createElement("video");
  if (!video.requestVideoFrameCallback || !video.canPlayType('video/webm; codecs="vp9"')) return null;

  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
  if (!gl) return null;
  const program = makeProgram(gl);
  const texture = gl.createTexture();
  if (!program || !texture) return null;
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const viewport = gl.getUniformLocation(program, "viewport");
  const center = gl.getUniformLocation(program, "center");
  const radius = gl.getUniformLocation(program, "radius");
  const strength = gl.getUniformLocation(program, "strength");
  gl.uniform1i(gl.getUniformLocation(program, "frames"), 0);

  const { notFoundLightOn, notFoundLightOff } = canvas.dataset;
  const soundOn = notFoundLightOn ? new Audio(notFoundLightOn) : null;
  const soundOff = notFoundLightOff ? new Audio(notFoundLightOff) : null;
  let activeSound: HTMLAudioElement | null = null;
  const playSound = (sound: HTMLAudioElement | null) => {
    activeSound?.pause();
    activeSound = sound;
    if (!sound) return;
    sound.currentTime = 0;
    void sound.play().catch(() => {});
  };

  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let observer: ResizeObserver;
  let animationFrame = 0;
  let videoFrame = 0;
  let textureReady = false;
  let pointer: number | null = null;
  let x = 0;
  let y = 0;
  let opacity = 0;
  let fadeFrom = 0;
  let fadeTo = 0;
  let fadeStart = 0;
  let fadeDuration = 0;

  const requestDraw = () => {
    if (!animationFrame) animationFrame = requestAnimationFrame(draw);
  };

  const draw = (now: number) => {
    animationFrame = 0;
    if (!textureReady) return;
    const width = page.clientWidth;
    const height = page.clientHeight;
    const ratio = Math.min(window.devicePixelRatio, 1.5);
    const pixelsWide = Math.max(1, Math.round(width * ratio));
    const pixelsHigh = Math.max(1, Math.round(height * ratio));
    if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
      canvas.width = pixelsWide;
      canvas.height = pixelsHigh;
    }

    const progress = fadeDuration ? Math.max(0, Math.min(1, (now - fadeStart) / fadeDuration)) : 1;
    const eased = progress * progress * (3 - 2 * progress);
    opacity = fadeFrom + (fadeTo - fadeFrom) * eased;
    gl.viewport(0, 0, pixelsWide, pixelsHigh);
    gl.uniform2f(viewport, pixelsWide, pixelsHigh);
    gl.uniform2f(center, x * ratio, y * ratio);
    const beamRadius = Math.max(MIN_RADIUS_PX, Math.min(MAX_RADIUS_PX, Math.min(width, height) * RADIUS_FRACTION));
    gl.uniform1f(radius, beamRadius * ratio);
    gl.uniform1f(strength, opacity);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.hidden = false;
    if (progress < 1) requestDraw();
  };

  const fade = (target: number, duration: number) => {
    fadeFrom = opacity;
    fadeTo = target;
    fadeStart = performance.now();
    fadeDuration = reducedMotion.matches ? 0 : duration;
    requestDraw();
  };

  const aim = (event: PointerEvent) => {
    const bounds = page.getBoundingClientRect();
    x = event.clientX - bounds.left;
    y = event.clientY - bounds.top;
    requestDraw();
  };

  const turnOff = (playClick = false) => {
    if (pointer === null) return;
    const id = pointer;
    pointer = null;
    if (page.hasPointerCapture(id)) page.releasePointerCapture(id);
    fade(0, FADE_OUT_MS);
    playSound(playClick ? soundOff : null);
  };

  const dispose = () => {
    listeners.abort();
    observer.disconnect();
    turnOff();
    playSound(null);
    cancelAnimationFrame(animationFrame);
    video.cancelVideoFrameCallback(videoFrame);
    video.pause();
    video.removeAttribute("src");
    video.load();
    gl.deleteTexture(texture);
    gl.deleteProgram(program);
    canvas.hidden = true;
    fallback();
  };

  const upload = () => {
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    try {
      if (textureReady) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, video);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        if (gl.getError() !== gl.NO_ERROR) throw new Error("Video texture unavailable");
        textureReady = true;
      }
    } catch {
      dispose();
      return;
    }
    requestDraw();
  };

  const drawNextFrame = () => {
    upload();
    if (!listeners.signal.aborted) videoFrame = video.requestVideoFrameCallback(drawNextFrame);
  };

  page.addEventListener("pointerdown", (event) => {
    if (canvas.hidden || event.pointerType !== "mouse" || event.button !== 0 || pointer !== null) return;
    if (event.target !== page && event.target !== posterVideo) return;
    pointer = event.pointerId;
    page.setPointerCapture(pointer);
    aim(event);
    fade(1, FADE_IN_MS);
    playSound(soundOn);
  }, options);
  page.addEventListener("pointermove", (event) => {
    if (event.pointerId !== pointer) return;
    if (event.buttons & 1) aim(event);
    else turnOff(true);
  }, options);
  const finish = (event: PointerEvent) => {
    if (event.pointerId === pointer) turnOff(event.type === "pointerup");
  };
  page.addEventListener("pointerup", finish, options);
  page.addEventListener("pointercancel", finish, options);
  page.addEventListener("lostpointercapture", finish, options);
  window.addEventListener("blur", () => turnOff(), options);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) turnOff();
  }, options);
  canvas.addEventListener("webglcontextlost", dispose, options);
  video.addEventListener("error", dispose, options);
  video.addEventListener("loadeddata", upload, options);
  observer = new ResizeObserver(requestDraw);
  observer.observe(page);
  videoFrame = video.requestVideoFrameCallback(drawNextFrame);
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = source;
  return video;
}
