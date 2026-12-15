import * as THREE from 'three';

/**
 * Real-time soft studio lightbox contact shadow catcher (like Three.js / drei ContactShadows).
 * Renders the squishy + tabletop items from underneath into an offscreen RT, applies a
 * 2-pass separable Gaussian blur, and projects a velvety dark-lavender studio AO shadow onto y = 0.001.
 */
export class ContactShadowRig {
  public readonly group = new THREE.Group();

  private readonly shadowCamera: THREE.OrthographicCamera;
  private readonly rtA: THREE.WebGLRenderTarget;
  private readonly rtB: THREE.WebGLRenderTarget;
  private readonly depthMaterial: THREE.MeshDepthMaterial;
  private readonly blurPlane: THREE.Mesh;
  private readonly blurScene = new THREE.Scene();
  private readonly blurCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly blurMatH: THREE.ShaderMaterial;
  private readonly blurMatV: THREE.ShaderMaterial;
  private readonly shadowPlane: THREE.Mesh;

  private readonly extent = 4.6;
  private readonly resolution = 256;

  constructor() {
    this.rtA = new THREE.WebGLRenderTarget(this.resolution, this.resolution, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.rtB = new THREE.WebGLRenderTarget(this.resolution, this.resolution, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    const half = this.extent / 2;
    this.shadowCamera = new THREE.OrthographicCamera(-half, half, half, -half, 0.01, 2.6);
    // Look straight UP from just beneath y = 0
    this.shadowCamera.position.set(0, -0.02, 0);
    this.shadowCamera.rotation.set(Math.PI / 2, 0, 0);

    // Custom depth override shader producing soft proximity-based studio contact shadow
    this.depthMaterial = new THREE.MeshDepthMaterial();
    this.depthMaterial.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
        'float d = clamp(1.0 - fragCoordZ, 0.0, 1.0); float a = pow(d, 3.0) * 0.57; gl_FragColor = vec4(0.16, 0.075, 0.065, a);',
      );
    };
    this.depthMaterial.depthTest = true;
    this.depthMaterial.depthWrite = true;

    const createBlurMat = (dirX: number, dirY: number): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        uniforms: {
          tDiffuse: { value: null },
          uDir: { value: new THREE.Vector2(dirX / this.resolution, dirY / this.resolution) },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D tDiffuse;
          uniform vec2 uDir;
          varying vec2 vUv;
          void main() {
            vec4 sum = vec4(0.0);
            sum += texture2D(tDiffuse, vUv - uDir * 4.0) * 0.055;
            sum += texture2D(tDiffuse, vUv - uDir * 3.0) * 0.090;
            sum += texture2D(tDiffuse, vUv - uDir * 2.0) * 0.125;
            sum += texture2D(tDiffuse, vUv - uDir * 1.0) * 0.155;
            sum += texture2D(tDiffuse, vUv) * 0.150;
            sum += texture2D(tDiffuse, vUv + uDir * 1.0) * 0.155;
            sum += texture2D(tDiffuse, vUv + uDir * 2.0) * 0.125;
            sum += texture2D(tDiffuse, vUv + uDir * 3.0) * 0.090;
            sum += texture2D(tDiffuse, vUv + uDir * 4.0) * 0.055;
            gl_FragColor = sum;
          }
        `,
        depthTest: false,
        depthWrite: false,
      });

    this.blurMatH = createBlurMat(1.15, 0);
    this.blurMatV = createBlurMat(0, 1.15);
    this.blurPlane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blurMatH);
    this.blurScene.add(this.blurPlane);

    const planeGeo = new THREE.PlaneGeometry(this.extent, this.extent);
    planeGeo.rotateX(-Math.PI / 2);
    const planeMat = new THREE.MeshBasicMaterial({
      map: this.rtA.texture,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.shadowPlane = new THREE.Mesh(planeGeo, planeMat);
    this.shadowPlane.position.y = 0.002;
    this.shadowPlane.scale.z = -1; // Align ortho upward view with tabletop world Z
    this.group.add(this.shadowPlane);
  }

  public render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, hiddenDuringPass: THREE.Object3D[]): void {
    const prevTarget = renderer.getRenderTarget();
    const prevOverride = scene.overrideMaterial;
    const prevBg = scene.background;
    const prevClearAlpha = renderer.getClearAlpha();

    // Hide shadow plane & studio backdrop during shadow capture
    this.shadowPlane.visible = false;
    const prevVis = hiddenDuringPass.map((o) => o.visible);
    for (const o of hiddenDuringPass) o.visible = false;

    scene.background = null;
    scene.overrideMaterial = this.depthMaterial;
    renderer.setClearAlpha(0);

    renderer.setRenderTarget(this.rtA);
    renderer.clear();
    renderer.render(scene, this.shadowCamera);

    // 2-pass separable Gaussian blur for silky lightbox shadow falloff
    scene.overrideMaterial = null;
    this.blurPlane.material = this.blurMatH;
    this.blurMatH.uniforms.tDiffuse.value = this.rtA.texture;
    renderer.setRenderTarget(this.rtB);
    renderer.clear();
    renderer.render(this.blurScene, this.blurCamera);

    this.blurPlane.material = this.blurMatV;
    this.blurMatV.uniforms.tDiffuse.value = this.rtB.texture;
    renderer.setRenderTarget(this.rtA);
    renderer.clear();
    renderer.render(this.blurScene, this.blurCamera);

    // Restore renderer & scene cleanly
    renderer.setRenderTarget(prevTarget);
    renderer.setClearAlpha(prevClearAlpha);
    scene.overrideMaterial = prevOverride;
    scene.background = prevBg;
    this.shadowPlane.visible = true;
    for (let i = 0; i < hiddenDuringPass.length; i++) {
      hiddenDuringPass[i].visible = prevVis[i];
    }
  }

  public dispose(): void {
    this.rtA.dispose();
    this.rtB.dispose();
    this.depthMaterial.dispose();
    this.blurMatH.dispose();
    this.blurMatV.dispose();
    this.blurPlane.geometry.dispose();
    this.shadowPlane.geometry.dispose();
    (this.shadowPlane.material as THREE.Material).dispose();
  }
}
