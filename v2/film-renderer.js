function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
  return shader;
}

const mediaRevealDuration = 1500;

export function mediaRevealProgress(elapsed) {
  if (elapsed >= mediaRevealDuration) return 1;
  return 1 - 2 ** (-10 * elapsed / mediaRevealDuration);
}

export function createFilmRenderer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false });
  if (!gl) return null;
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, `
    attribute vec2 f;
    uniform vec2 viewport;
    uniform vec4 box;
    uniform vec2 crop;
    uniform vec2 cropAnchor;
    uniform float movement;
    varying vec2 uv;
    varying vec2 frameUV;
    void main() {
      float force = clamp(movement, -.4, .4);
      vec2 world = box.xy + f * box.zw - viewport * .5;
      float depth = cos(abs(world.x) * 1.8 / viewport.x * 3.14159265) * force * 800.0;
      depth += sin(f.x - 10.0) * force * 200.0;
      world.x += sin(f.y * 3.14159265) * movement * .625 * box.z;
      vec2 clip = world / viewport * vec2(2.0, -2.0);
      gl_Position = vec4(clip, 0.0, (600.0 - depth) / 600.0);
      uv = f * crop + (1.0 - crop) * cropAnchor;
      frameUV = f;
    }
  `));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, `
    precision mediump float;
    uniform sampler2D picture;
    uniform sampler2D motionPicture;
    uniform vec3 fill;
    uniform float tint;
    uniform float loaded;
    uniform float reveal;
    uniform vec2 fit;
    varying vec2 uv;
    varying vec2 frameUV;
    void main() {
      vec3 photo = mix(vec3(.93), texture2D(picture, mix(uv, vec2(.5), tint)).rgb, loaded);
      if (reveal > 0.0) {
        vec2 displacement = photo.rg;
        vec2 drift = vec2(displacement.x - displacement.y, displacement.x + displacement.y) * .07071;
        vec2 videoUV = (frameUV - .5) * fit + .5;
        vec3 from = texture2D(picture, uv + drift * reveal).rgb;
        vec3 to = texture2D(motionPicture, videoUV - drift * (1.0 - reveal)).rgb;
        bool outside = any(lessThan(videoUV, vec2(0.0))) || any(greaterThan(videoUV, vec2(1.0)));
        photo = reveal >= .8 && outside ? vec3(0.0) : mix(from, to, reveal);
      }
      gl_FragColor = vec4(mix(photo, fill, smoothstep(.96, 1.0, tint)), 1.0);
    }
  `));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const uniform = name => gl.getUniformLocation(program, name);
  const controls = Object.fromEntries(['viewport', 'box', 'crop', 'cropAnchor', 'movement', 'fill', 'tint', 'loaded', 'reveal', 'fit'].map(name => [name, uniform(name)]));
  const vertices = [];
  const segments = 36;
  for (let row = 0; row < segments; row++) {
    for (let column = 0; column <= segments; column++) {
      vertices.push(column / segments, row / segments, column / segments, (row + 1) / segments);
    }
    if (row < segments - 1) vertices.push(1, (row + 1) / segments, 0, (row + 1) / segments);
  }
  const mesh = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
  const attribute = gl.getAttribLocation(program, 'f');
  gl.enableVertexAttribArray(attribute);
  gl.vertexAttribPointer(attribute, 2, gl.FLOAT, false, 0, 0);
  const cache = new WeakMap();
  const loadPlaceholder = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, loadPlaceholder);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([237, 237, 237, 255]));
  gl.uniform1i(uniform('picture'), 0);
  gl.uniform1i(uniform('motionPicture'), 1);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, loadPlaceholder);
  gl.activeTexture(gl.TEXTURE0);
  let videoTexture;
  let videoWidth = 0;
  let videoHeight = 0;

  function createTexture() {
    const entry = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, entry);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return entry;
  }

  function texture(image) {
    if (cache.has(image)) return cache.get(image);
    if (!image.complete || !image.naturalWidth) return loadPlaceholder;
    const entry = createTexture();
    let source = image;
    const limit = Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const longest = Math.max(image.naturalWidth, image.naturalHeight);
    if (longest > limit) {
      source = document.createElement('canvas');
      source.width = Math.round(image.naturalWidth / longest * limit);
      source.height = Math.round(image.naturalHeight / longest * limit);
      source.getContext('2d').drawImage(image, 0, 0, source.width, source.height);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    cache.set(image, entry);
    return entry;
  }

  function uploadMedia(media) {
    if (!(media instanceof HTMLVideoElement)) {
      gl.bindTexture(gl.TEXTURE_2D, texture(media));
      return media.naturalWidth / media.naturalHeight;
    }
    videoTexture ??= createTexture();
    gl.bindTexture(gl.TEXTURE_2D, videoTexture);
    if (videoWidth !== media.videoWidth || videoHeight !== media.videoHeight) {
      videoWidth = media.videoWidth;
      videoHeight = media.videoHeight;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, media);
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, media);
    }
    return videoWidth / videoHeight;
  }

  return {
    begin(width, height) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(controls.viewport, width, height);
    },
    draw(image, { x, y, width, height, coverX = .5, coverY = .5 }, movement, tint, color, zoom, media, reveal = 0) {
      const posterTexture = texture(image);
      gl.bindTexture(gl.TEXTURE_2D, posterTexture);
      const sourceRatio = image.naturalWidth / (image.naturalHeight || 1);
      const targetRatio = width / height;
      const horizontal = sourceRatio > targetRatio ? targetRatio / sourceRatio : 1;
      const vertical = sourceRatio && sourceRatio < targetRatio ? sourceRatio / targetRatio : 1;
      gl.uniform2f(controls.crop, horizontal * zoom, vertical * zoom);
      gl.uniform2f(controls.cropAnchor, coverX, coverY);
      gl.uniform4f(controls.box, x, y, width, height);
      gl.uniform1f(controls.movement, movement);
      gl.uniform1f(controls.tint, tint);
      gl.uniform1f(controls.loaded, posterTexture === loadPlaceholder ? 0 : 1);
      gl.uniform1f(controls.reveal, reveal);
      gl.uniform3f(controls.fill, color[0] / 255, color[1] / 255, color[2] / 255);
      if (media && reveal > 0) {
        gl.activeTexture(gl.TEXTURE1);
        const mediaRatio = uploadMedia(media);
        gl.uniform2f(controls.fit, Math.max(1, targetRatio / mediaRatio), Math.max(1, mediaRatio / targetRatio));
        gl.activeTexture(gl.TEXTURE0);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, vertices.length / 2);
    },
  };
}
