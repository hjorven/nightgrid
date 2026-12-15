// Small WebGL2 renderer: tone map + light field + ordered dither (03-design.md 3.3, 8.2, 8.3).
import { FS_COMP, FS_LIGHT, FS_SOLID, VS_FULL, VS_LIGHT, VS_SOLID, VS_SCREEN, FS_GLOBE } from './shaders';

export interface Frame {
  camPx: [number, number]; // integer art-pixel offset (world * zoom)
  zoom: number;
  lights: Float32Array;
  nLights: number;
  lines: Float32Array; // x,y,r,g,b,a per vertex (world)
  nLines: number; // vertices
  points: Float32Array; // x,y,r,g,b,a (world), size 1 art px
  nPoints: number;
  points2: Float32Array; // size 2 art px
  nPoints2: number;
  screenLines: Float32Array; // screen space art px
  nScreenLines: number;
  termX: number;
  bright: number;
  lightScale: number;
}

export class GLMap {
  gl: WebGL2RenderingContext;
  W = 1;
  H = 1;
  n = 1;
  private pComp: WebGLProgram;
  private pLight: WebGLProgram;
  private pSolid: WebGLProgram;
  private pScreen: WebGLProgram;
  private pGlobe: WebGLProgram | null = null;
  private tone: WebGLTexture;
  private lightTex: WebGLTexture;
  private fb: WebGLFramebuffer;
  private quad: WebGLBuffer;
  private ib: WebGLBuffer;
  private vb: WebGLBuffer;
  private vaoLight: WebGLVertexArrayObject;
  private vaoComp: WebGLVertexArrayObject;
  private vaoSolid: WebGLVertexArrayObject;
  private vaoScreen: WebGLVertexArrayObject;
  private lw = 1;
  private lh = 1;
  half = false;
  worldW = 2000;
  worldH = 1300;
  private u = new Map<string, WebGLUniformLocation | null>();
  globeTex: WebGLTexture | null = null;
  globeLights: WebGLTexture | null = null;

  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true, alpha: false });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    this.pComp = this.prog(VS_FULL, FS_COMP);
    this.pLight = this.prog(VS_LIGHT, FS_LIGHT);
    this.pSolid = this.prog(VS_SOLID, FS_SOLID);
    this.pScreen = this.prog(VS_SCREEN, FS_SOLID);
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.ib = gl.createBuffer()!;
    this.vb = gl.createBuffer()!;
    // VAOs
    this.vaoComp = gl.createVertexArray()!;
    gl.bindVertexArray(this.vaoComp);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    const ca = gl.getAttribLocation(this.pComp, 'a');
    gl.enableVertexAttribArray(ca); gl.vertexAttribPointer(ca, 2, gl.FLOAT, false, 0, 0);
    this.vaoLight = gl.createVertexArray()!;
    gl.bindVertexArray(this.vaoLight);
    const la = gl.getAttribLocation(this.pLight, 'a');
    const li = gl.getAttribLocation(this.pLight, 'inst');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(la); gl.vertexAttribPointer(la, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ib);
    gl.enableVertexAttribArray(li); gl.vertexAttribPointer(li, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(li, 1);
    this.vaoSolid = this.solidVao(this.pSolid);
    this.vaoScreen = this.solidVao(this.pScreen);
    gl.bindVertexArray(null);
    this.tone = gl.createTexture()!;
    this.lightTex = gl.createTexture()!;
    this.fb = gl.createFramebuffer()!;
  }

  private solidVao(p: WebGLProgram): WebGLVertexArrayObject {
    const gl = this.gl;
    const v = gl.createVertexArray()!;
    gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vb);
    const a = gl.getAttribLocation(p, 'a');
    const c = gl.getAttribLocation(p, 'c');
    gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(c); gl.vertexAttribPointer(c, 4, gl.FLOAT, false, 24, 8);
    return v;
  }

  private prog(vs: string, fs: string): WebGLProgram {
    const gl = this.gl;
    const sh = (type: number, src: string): WebGLShader => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    return p;
  }

  private U(p: WebGLProgram, name: string): WebGLUniformLocation | null {
    const key = name + ':' + (p === this.pComp ? 'c' : p === this.pLight ? 'l' : p === this.pSolid ? 's' : p === this.pScreen ? 'x' : 'g');
    if (!this.u.has(key)) this.u.set(key, this.gl.getUniformLocation(p, name));
    return this.u.get(key)!;
  }

  setTone(rg: Uint8Array, w: number, h: number): void {
    const gl = this.gl;
    this.worldW = w; this.worldH = h;
    gl.bindTexture(gl.TEXTURE_2D, this.tone);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, w, h, 0, gl.RG, gl.UNSIGNED_BYTE, rg);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  patchTone(x: number, y: number, w: number, h: number, rg: Uint8Array): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tone);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RG, gl.UNSIGNED_BYTE, rg);
  }

  /** Art-pixel buffer from device pixels (03-design.md 3.3, Kunstpixel). Returns the CSS size to apply. */
  resize(devW: number, devH: number, dpr: number, phone: boolean): { cssW: number; cssH: number } {
    const n = Math.max(1, Math.round(dpr));
    this.n = n;
    const W = Math.max(1, Math.floor(devW / n));
    const H = Math.max(1, Math.floor(devH / n));
    if (W !== this.W || H !== this.H || this.half !== phone) {
      this.W = W; this.H = H; this.half = phone;
      this.canvas.width = W; this.canvas.height = H;
      const gl = this.gl;
      this.lw = phone ? Math.max(1, W >> 1) : W;
      this.lh = phone ? Math.max(1, H >> 1) : H;
      gl.bindTexture(gl.TEXTURE_2D, this.lightTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, this.lw, this.lh, 0, gl.RED, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.lightTex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    return { cssW: (W * n) / dpr, cssH: (H * n) / dpr };
  }

  draw(f: Frame): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    // 1 light field
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, this.lw, this.lh);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (f.nLights > 0) {
      gl.useProgram(this.pLight);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ib);
      gl.bufferData(gl.ARRAY_BUFFER, f.lights.subarray(0, f.nLights * 4), gl.DYNAMIC_DRAW);
      gl.uniform2f(this.U(this.pLight, 'uRes'), this.W, this.H);
      gl.uniform2f(this.U(this.pLight, 'uCamPx'), f.camPx[0], f.camPx[1]);
      gl.uniform1f(this.U(this.pLight, 'uZoom'), f.zoom);
      gl.bindVertexArray(this.vaoLight);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, f.nLights);
      gl.disable(gl.BLEND);
    }
    // 2 compose
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.W, this.H);
    gl.useProgram(this.pComp);
    gl.bindVertexArray(this.vaoComp);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tone);
    gl.uniform1i(this.U(this.pComp, 'uTone'), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.lightTex);
    gl.uniform1i(this.U(this.pComp, 'uLight'), 1);
    gl.uniform2f(this.U(this.pComp, 'uRes'), this.W, this.H);
    gl.uniform2f(this.U(this.pComp, 'uWorld'), this.worldW, this.worldH);
    gl.uniform2f(this.U(this.pComp, 'uCamPx'), f.camPx[0], f.camPx[1]);
    gl.uniform1f(this.U(this.pComp, 'uZoom'), f.zoom);
    gl.uniform1f(this.U(this.pComp, 'uTermX'), f.termX);
    gl.uniform1f(this.U(this.pComp, 'uBright'), f.bright);
    gl.uniform1f(this.U(this.pComp, 'uLightScale'), f.lightScale);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // 3 lines and points
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.pSolid);
    gl.uniform2f(this.U(this.pSolid, 'uRes'), this.W, this.H);
    gl.uniform2f(this.U(this.pSolid, 'uCamPx'), f.camPx[0], f.camPx[1]);
    gl.uniform1f(this.U(this.pSolid, 'uZoom'), f.zoom);
    gl.bindVertexArray(this.vaoSolid);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vb);
    if (f.nLines) {
      gl.bufferData(gl.ARRAY_BUFFER, f.lines.subarray(0, f.nLines * 6), gl.DYNAMIC_DRAW);
      gl.uniform1f(this.U(this.pSolid, 'uPt'), 1);
      gl.drawArrays(gl.LINES, 0, f.nLines);
    }
    if (f.nPoints) {
      gl.bufferData(gl.ARRAY_BUFFER, f.points.subarray(0, f.nPoints * 6), gl.DYNAMIC_DRAW);
      gl.uniform1f(this.U(this.pSolid, 'uPt'), 1);
      gl.drawArrays(gl.POINTS, 0, f.nPoints);
    }
    if (f.nPoints2) {
      gl.bufferData(gl.ARRAY_BUFFER, f.points2.subarray(0, f.nPoints2 * 6), gl.DYNAMIC_DRAW);
      gl.uniform1f(this.U(this.pSolid, 'uPt'), 2);
      gl.drawArrays(gl.POINTS, 0, f.nPoints2);
    }
    if (f.nScreenLines) {
      gl.useProgram(this.pScreen);
      gl.bindVertexArray(this.vaoScreen);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vb);
      gl.uniform2f(this.U(this.pScreen, 'uRes'), this.W, this.H);
      gl.uniform1f(this.U(this.pScreen, 'uPt'), 1);
      gl.bufferData(gl.ARRAY_BUFFER, f.screenLines.subarray(0, f.nScreenLines * 6), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.LINES, 0, f.nScreenLines);
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  // ---------------- globe (world grid finale) ----------------
  setGlobe(tone: Uint8Array, w: number, h: number, lights: Uint8Array, lw: number, lh: number): void {
    const gl = this.gl;
    if (!this.pGlobe) this.pGlobe = this.prog(VS_FULL, FS_GLOBE);
    const mk = (t: WebGLTexture | null, data: Uint8Array, W: number, H: number, fmt: number, ifmt: number): WebGLTexture => {
      const tex = t ?? gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, W, H, 0, fmt, gl.UNSIGNED_BYTE, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return tex;
    };
    this.globeTex = mk(this.globeTex, tone, w, h, gl.RG, gl.RG8);
    this.globeLights = mk(this.globeLights, lights, lw, lh, gl.RED, gl.R8);
  }

  drawGlobe(rot: number, sun: number, radiusPx: number, cx = this.W / 2, cy = this.H / 2): void {
    const gl = this.gl;
    if (!this.pGlobe || gl.isContextLost()) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.W, this.H);
    gl.useProgram(this.pGlobe);
    gl.bindVertexArray(this.vaoComp);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.globeTex);
    gl.uniform1i(this.U(this.pGlobe, 'uTone'), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.globeLights);
    gl.uniform1i(this.U(this.pGlobe, 'uLights'), 1);
    gl.uniform2f(this.U(this.pGlobe, 'uRes'), this.W, this.H);
    gl.uniform1f(this.U(this.pGlobe, 'uRot'), rot);
    gl.uniform1f(this.U(this.pGlobe, 'uSun'), sun);
    gl.uniform1f(this.U(this.pGlobe, 'uR'), radiusPx);
    gl.uniform2f(this.U(this.pGlobe, 'uC'), cx, cy);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }
}
