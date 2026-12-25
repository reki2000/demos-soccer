// Shallow depth of field for close-ups: the picture is drawn into a texture
// with its depth, then everything away from the focus distance is softened.
import * as THREE from 'three';

const SHADER = `
precision highp float;
uniform sampler2D picture, depth;
uniform vec2 lens;   // near, far
uniform vec2 pixel;  // blur radius of one unit in uv
uniform float focus, amount;
varying vec2 at;
float metres(vec2 p) {
  float z = texture2D(depth, p).r * 2. - 1.;
  return 2. * lens.x * lens.y / (lens.y + lens.x - z * (lens.y - lens.x));
}
// Circle of confusion 0..1; a metre or so around the subject stays sharp.
float soft(float d) { return amount * smoothstep(.10, .85, abs(1. / focus - 1. / d) * focus); }
void main() {
  float here = metres(at), own = soft(here);
  vec4 sum = vec4(texture2D(picture, at).rgb, 1.);
  float turn = fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5) * .7;
  for (int i = 1; i <= 16; i++) {
    float r = sqrt(float(i) / 16.), a = float(i) * 2.39996 + turn;
    vec2 p = at + vec2(cos(a), sin(a)) * r * pixel;
    float there = metres(p), blur = soft(there);
    // Something sharp in front never smears over what is behind it.
    float reach = there > here ? min(blur, own) : blur;
    float w = smoothstep(r - .25, r + .05, reach);
    sum += vec4(texture2D(picture, p).rgb, 1.) * w;
  }
  gl_FragColor = vec4(sum.rgb / sum.a, 1.);
}`;

export class FocusBlur {
  constructor() {
    this.amount = 0;
    this.size = new THREE.Vector2();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.uniforms = { picture: { value: null }, depth: { value: null }, lens: { value: new THREE.Vector2() },
      pixel: { value: new THREE.Vector2() }, focus: { value: 5 }, amount: { value: 0 } };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.uniforms,
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: SHADER, depthTest: false, depthWrite: false, toneMapped: false }));
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
  }

  prepare(renderer) {
    renderer.getDrawingBufferSize(this.size);
    const { x, y } = this.size;
    if (!this.target) {
      this.target = new THREE.WebGLRenderTarget(x, y, { samples: 4, stencilBuffer: true,
        depthTexture: Object.assign(new THREE.DepthTexture(x, y, THREE.UnsignedInt248Type), { format: THREE.DepthStencilFormat }) });
      // Finished colours go into the texture, exactly as they would on screen.
      this.target.isXRRenderTarget = true;
      this.target.texture.colorSpace = THREE.SRGBColorSpace;
      this.target.texture.internalFormat = 'RGBA8';
    } else if (this.target.width !== x || this.target.height !== y) this.target.setSize(x, y);
    this.uniforms.picture.value = this.target.texture;
    this.uniforms.depth.value = this.target.depthTexture;
  }

  render(renderer, scene, camera, distance) {
    this.prepare(renderer);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    this.uniforms.lens.value.set(camera.near, camera.far);
    this.uniforms.pixel.value.set(.015 / camera.aspect, .015);
    this.uniforms.focus.value = distance;
    this.uniforms.amount.value = this.amount;
    renderer.render(this.scene, this.camera);
  }
}
