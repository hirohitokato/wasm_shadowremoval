export const vertexShaderSource = `
attribute vec2 aPosition;
attribute vec2 aUv;
varying vec2 vUv;

void main() {
  vUv = aUv;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`

export const blurFragmentShaderSource = `
precision mediump float;

varying vec2 vUv;
uniform sampler2D uTexture;
uniform vec2 uDirection;
uniform vec2 uTexelSize;
uniform float uRadius;

float toLuminance(vec3 color) {
  return dot(color, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec2 offset = uDirection * uTexelSize * max(uRadius, 1.0);
  float center = toLuminance(texture2D(uTexture, vUv).rgb) * 0.227027;
  float sideA = toLuminance(texture2D(uTexture, vUv + offset * 1.384615).rgb) * 0.316216;
  float sideB = toLuminance(texture2D(uTexture, vUv - offset * 1.384615).rgb) * 0.316216;
  float sideC = toLuminance(texture2D(uTexture, vUv + offset * 3.230769).rgb) * 0.070270;
  float sideD = toLuminance(texture2D(uTexture, vUv - offset * 3.230769).rgb) * 0.070270;

  float blurred = center + sideA + sideB + sideC + sideD;
  gl_FragColor = vec4(vec3(blurred), 1.0);
}
`

export const composeFragmentShaderSource = `
precision mediump float;

varying vec2 vUv;
uniform sampler2D uSourceTexture;
uniform sampler2D uBlurTexture;
uniform float uStrength;

void main() {
  vec3 source = texture2D(uSourceTexture, vUv).rgb;
  float smoothLight = max(texture2D(uBlurTexture, vUv).r, 0.08);
  float baseLight = max(dot(source, vec3(0.299, 0.587, 0.114)), 0.08);

  vec3 flattened = source * (baseLight / smoothLight);
  vec3 restored = mix(source, flattened, uStrength);
  gl_FragColor = vec4(clamp(restored, 0.0, 1.0), 1.0);
}
`

export const textureCopyFragmentShaderSource = `
precision mediump float;

varying vec2 vUv;
uniform sampler2D uTexture;

void main() {
  gl_FragColor = texture2D(uTexture, vUv);
}
`
