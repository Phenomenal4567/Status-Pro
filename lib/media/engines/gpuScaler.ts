import {
  registerVideoSampleTransformer,
  VideoSample,
  type VideoSampleTransformationDescription,
} from 'mediabunny';

let registered = false;

interface GlScalerState {
  canvas: OffscreenCanvas;
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  texture: WebGLTexture;
  uCropRect: WebGLUniformLocation | null;
  uTexelStep: WebGLUniformLocation | null;
  uUseBoxFilter: WebGLUniformLocation | null;
  width: number;
  height: number;
}

let glState: GlScalerState | null = null;
let glUnavailable = false;

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[4] = vec2[4](
  vec2(-1.0, -1.0),
  vec2( 1.0, -1.0),
  vec2(-1.0,  1.0),
  vec2( 1.0,  1.0)
);
const vec2 UV[4] = vec2[4](
  vec2(0.0, 1.0),
  vec2(1.0, 1.0),
  vec2(0.0, 0.0),
  vec2(1.0, 0.0)
);
uniform vec4 uCropRect; // x0, y0, w, h in normalized [0..1]
out vec2 vUv;
void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
  vUv = uCropRect.xy + UV[gl_VertexID] * uCropRect.zw;
}`;

// High-quality 4-tap supersampled bilinear filter for crisp 2x+ downscales (e.g. 4K -> 1080p)
// without aliasing, running entirely on GPU texture hardware.
const FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexelStep;
uniform int uUseBoxFilter;
in vec2 vUv;
out vec4 outColor;
void main() {
  if (uUseBoxFilter == 1) {
    vec2 d = uTexelStep;
    vec4 c0 = texture(uTex, vUv + vec2(-d.x, -d.y));
    vec4 c1 = texture(uTex, vUv + vec2( d.x, -d.y));
    vec4 c2 = texture(uTex, vUv + vec2(-d.x,  d.y));
    vec4 c3 = texture(uTex, vUv + vec2( d.x,  d.y));
    outColor = vec4(((c0 + c1 + c2 + c3) * 0.25).rgb, 1.0);
  } else {
    outColor = vec4(texture(uTex, vUv).rgb, 1.0);
  }
}`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function getOrCreateGlScaler(width: number, height: number): GlScalerState | null {
  if (glUnavailable || typeof OffscreenCanvas === 'undefined') return null;

  if (glState) {
    if (glState.gl.isContextLost()) {
      glState = null;
    } else {
      if (glState.width !== width || glState.height !== height) {
        glState.canvas.width = width;
        glState.canvas.height = height;
        glState.width = width;
        glState.height = height;
        glState.gl.viewport(0, 0, width, height);
      }
      return glState;
    }
  }

  try {
    const canvas = new OffscreenCanvas(width, height);
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      desynchronized: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      glUnavailable = true;
      return null;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      glUnavailable = true;
      return null;
    }

    const program = gl.createProgram();
    if (!program) {
      glUnavailable = true;
      return null;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      glUnavailable = true;
      return null;
    }

    const texture = gl.createTexture();
    if (!texture) {
      gl.deleteProgram(program);
      glUnavailable = true;
      return null;
    }

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    gl.useProgram(program);
    gl.viewport(0, 0, width, height);

    glState = {
      canvas,
      gl,
      program,
      texture,
      uCropRect: gl.getUniformLocation(program, 'uCropRect'),
      uTexelStep: gl.getUniformLocation(program, 'uTexelStep'),
      uUseBoxFilter: gl.getUniformLocation(program, 'uUseBoxFilter'),
      width,
      height,
    };
    return glState;
  } catch {
    glUnavailable = true;
    return null;
  }
}

export function disposeGpuScaler(): void {
  if (!glState) return;
  try {
    const { gl, program, texture } = glState;
    gl.deleteTexture(texture);
    gl.deleteProgram(program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    // ignore
  }
  glState = null;
}

function gpuTransformSample(
  sample: VideoSample,
  description: VideoSampleTransformationDescription,
): VideoSample | null {
  // Handle the hot-path opaque resize/crop cases on GPU; delegate rotation/flip/alpha/contain to Mediabunny 2D fallback
  if (
    description.rotation !== 0 ||
    description.flip ||
    description.alpha === 'keep' ||
    description.fit === 'contain'
  ) {
    return null;
  }

  const srcW = sample.displayWidth;
  const srcH = sample.displayHeight;
  if (srcW <= 0 || srcH <= 0) return null;

  const state = getOrCreateGlScaler(description.width, description.height);
  if (!state) return null;

  let videoFrame: VideoFrame | null = null;
  try {
    videoFrame = sample.toVideoFrame();
    const { gl, canvas, texture, uCropRect, uTexelStep, uUseBoxFilter } = state;

    // Compute normalized crop rectangle + cover fit adjustments
    const crop = description.crop;
    let cropX = crop.left;
    let cropY = crop.top;
    let cropW = crop.width;
    let cropH = crop.height;

    if (description.fit === 'cover') {
      const srcAspect = cropW / cropH;
      const dstAspect = description.width / description.height;
      if (srcAspect > dstAspect) {
        const nextW = cropH * dstAspect;
        cropX += (cropW - nextW) / 2;
        cropW = nextW;
      } else if (srcAspect < dstAspect) {
        const nextH = cropW / dstAspect;
        cropY += (cropH - nextH) / 2;
        cropH = nextH;
      }
    }

    const scaleX = cropW / description.width;
    const scaleY = cropH / description.height;
    const useBox = scaleX >= 1.5 || scaleY >= 1.5 ? 1 : 0;

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, videoFrame);

    gl.uniform4f(uCropRect, cropX / srcW, cropY / srcH, cropW / srcW, cropH / srcH);
    // Offset by 0.25 of an output pixel in source UV space for 4-tap supersampling
    gl.uniform2f(
      uTexelStep,
      (cropW / srcW) / (description.width * 4),
      (cropH / srcH) / (description.height * 4),
    );
    gl.uniform1i(uUseBoxFilter, useBox);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    return new VideoSample(canvas, {
      timestamp: sample.timestamp,
      duration: sample.duration,
      rotation: 0,
      flip: false,
      encodeOptions: sample.encodeOptions,
    });
  } catch {
    // Gracefully fall back to Mediabunny's built-in 2D canvas transformer
    return null;
  } finally {
    if (videoFrame) {
      try {
        videoFrame.close();
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Registers the GPU-accelerated WebGL2 video scaler once per runtime context (Worker or Window).
 */
export function ensureGpuScalerRegistered(): void {
  if (registered) return;
  registered = true;
  if (typeof OffscreenCanvas === 'undefined') return;
  try {
    registerVideoSampleTransformer(gpuTransformSample);
  } catch {
    // ignore if unsupported in environment
  }
}
