/**
 * Plays a "packed" hero film: the picture on top, a half-size cut-out mask of the character below.
 * The video element itself shows the picture behind the title; this draws only the character on a
 * canvas in front of it, so the runner passes in front of the letters. Two texture reads per
 * pixel, no library.
 */
const VS = "attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}";
const FS = "precision mediump float;varying vec2 v;uniform sampler2D t;void main(){float a=smoothstep(.08,.92,texture2D(t,vec2(v.x*.5,.6667+v.y*.3333)).g);vec3 c=texture2D(t,vec2(v.x,v.y*.6667)).rgb;gl_FragColor=vec4(c*a,a);}";

type FrameVideo = HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number; cancelVideoFrameCallback?: (id: number) => void };

export function drawCut(video: HTMLVideoElement, canvas: HTMLCanvasElement, width: number, height: number, onFirst: () => void): (() => void) | null {
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
  if (!gl) return null;
  canvas.width = width;
  canvas.height = height;
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram(), vs = compile(gl.VERTEX_SHADER, VS), fs = compile(gl.FRAGMENT_SHADER, FS);
  if (!prog || !vs || !fs) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);

  const v = video as FrameVideo;
  let alive = true, id = 0, first = true, last = -1;
  const draw = () => {
    if (!alive) return;
    if (video.readyState >= 2 && video.currentTime !== last) {
      last = video.currentTime;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (first) { first = false; onFirst(); }
    }
    next();
  };
  const next = () => { id = v.requestVideoFrameCallback ? v.requestVideoFrameCallback(draw) : requestAnimationFrame(draw); };
  next();
  return () => {
    alive = false;
    if (v.cancelVideoFrameCallback) v.cancelVideoFrameCallback(id);
    else cancelAnimationFrame(id);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
}
