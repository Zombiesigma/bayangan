import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// Pre-allocated scratch helpers (zero GC in render loop)
const _targetPos = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createRadialShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 12, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBrushedCardTexture(accentHex: string, lightMode: boolean): THREE.CanvasTexture {
  const w = 256;
  const h = 384;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const base = lightMode ? '#1E293B' : '#0E1525';
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, base);
  grad.addColorStop(1, lightMode ? '#0F172A' : '#152038');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine geometric inlay lines representing dossier / identity card
  ctx.strokeStyle = accentHex;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  ctx.globalAlpha = 0.16;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(w / 2, 48);
  ctx.lineTo(w / 2, h - 48);
  ctx.stroke();

  // Center diamond crest
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(w / 2, h / 2 - 44);
  ctx.lineTo(w / 2 + 32, h / 2);
  ctx.lineTo(w / 2, h / 2 + 44);
  ctx.lineTo(w / 2 - 32, h / 2);
  ctx.closePath();
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface Scene3DBackdropProps {
  theme: 'dark' | 'light';
  intensity?: 'normal' | 'subtle' | 'off';
  className?: string;
}

/**
 * Lightweight, studio-lit Three.js 3D centerpiece representing hidden-role cards & orbit ring.
 * Uses RoomEnvironment + ACESFilmicToneMapping + software-WebGL pacing guard.
 */
export function Scene3DBackdrop({
  theme,
  intensity = 'normal',
  className = '',
}: Scene3DBackdropProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    if (intensity === 'off') {
      return;
    }
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      const isSoftwareGl = detectSoftwareGl();
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = theme === 'dark' ? 1.15 : 1.05;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setSize(container.clientWidth || 320, container.clientHeight || 320);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        setFallback(true);
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);

      const scene = new THREE.Scene();
      const fogColor = theme === 'dark' ? 0x0b0f17 : 0xeef2f7;
      scene.fog = new THREE.FogExp2(fogColor, 0.055);

      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      pmrem.dispose();

      const camera = new THREE.PerspectiveCamera(
        42,
        Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
        0.1,
        80,
      );
      camera.position.set(0, 1.3, 8.2);
      camera.lookAt(0, 0.15, 0);

      // Warm/cool studio lighting rig
      const hemi = new THREE.HemisphereLight(
        theme === 'dark' ? 0x8fb8ff : 0xdbeafe,
        theme === 'dark' ? 0x1e1b4b : 0x64748b,
        theme === 'dark' ? 0.9 : 1.1,
      );
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
      keyLight.position.set(5.5, 6.5, 5);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      keyLight.shadow.camera.left = -5;
      keyLight.shadow.camera.right = 5;
      keyLight.shadow.camera.top = 5;
      keyLight.shadow.camera.bottom = -5;
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x6366f1, 1.5);
      rimLight.position.set(-5, 2.2, -4.5);
      scene.add(rimLight);

      // Composite hero centerpiece group (8 distinct parts)
      const heroGroup = new THREE.Group();
      scene.add(heroGroup);

      // 1. Central beveled diamond monolith (symbolizing hidden identity)
      const diamondShape = new THREE.Shape();
      diamondShape.moveTo(0, 1.45);
      diamondShape.lineTo(0.85, 0);
      diamondShape.lineTo(0, -1.45);
      diamondShape.lineTo(-0.85, 0);
      diamondShape.closePath();

      const diamondGeo = new THREE.ExtrudeGeometry(diamondShape, {
        depth: 0.22,
        bevelEnabled: true,
        bevelThickness: 0.06,
        bevelSize: 0.05,
        bevelSegments: 3,
      });
      diamondGeo.center();

      const obsidianMat = new THREE.MeshStandardMaterial({
        color: theme === 'dark' ? 0x111827 : 0x1e293b,
        roughness: 0.28,
        metalness: 0.72,
      });
      const brushedGoldBlueMat = new THREE.MeshStandardMaterial({
        color: 0x3b82f6,
        roughness: 0.18,
        metalness: 0.92,
      });
      const violetTrimMat = new THREE.MeshStandardMaterial({
        color: 0x8b5cf6,
        roughness: 0.35,
        metalness: 0.78,
      });
      const glassCoreMat = new THREE.MeshPhysicalMaterial({
        color: 0x60a5fa,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.35,
        roughness: 0.1,
        metalness: 0.15,
        clearcoat: 1.0,
        transparent: true,
        opacity: isSoftwareGl ? 0.6 : 0.88,
      });

      const monolith = new THREE.Mesh(diamondGeo, obsidianMat);
      monolith.castShadow = !isSoftwareGl;
      heroGroup.add(monolith);

      // 2. Inner crystalline core lens
      const coreGeo = new THREE.OctahedronGeometry(0.42, 0);
      const coreMesh = new THREE.Mesh(coreGeo, glassCoreMat);
      coreMesh.scale.set(0.85, 1.15, 0.55);
      heroGroup.add(coreMesh);

      // 3 & 4. Orbiting machined rings
      const outerRingGeo = new THREE.TorusGeometry(2.15, 0.038, 16, 80);
      const outerRing = new THREE.Mesh(outerRingGeo, brushedGoldBlueMat);
      outerRing.rotation.x = Math.PI * 0.38;
      outerRing.rotation.y = Math.PI * 0.12;
      heroGroup.add(outerRing);

      const innerRingGeo = new THREE.TorusGeometry(1.62, 0.028, 14, 64);
      const innerRing = new THREE.Mesh(innerRingGeo, violetTrimMat);
      innerRing.rotation.x = Math.PI * 0.62;
      innerRing.rotation.y = -Math.PI * 0.25;
      heroGroup.add(innerRing);

      // 5, 6, 7. Three floating dossier identity cards (Civilian, Undercover, Mr. White)
      const cardTex1 = createBrushedCardTexture('#3B82F6', theme === 'light');
      const cardTex2 = createBrushedCardTexture('#8B5CF6', theme === 'light');
      const cardTex3 = createBrushedCardTexture('#E2E8F0', theme === 'light');
      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      cardTex1.anisotropy = maxAniso;
      cardTex2.anisotropy = maxAniso;
      cardTex3.anisotropy = maxAniso;

      const cardGeo = new THREE.BoxGeometry(0.95, 1.42, 0.04);
      const cardEdgeMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.42,
        metalness: 0.7,
      });

      const makeCard = (faceTex: THREE.CanvasTexture) => {
        const faceMat = new THREE.MeshStandardMaterial({
          map: faceTex,
          roughness: 0.38,
          metalness: 0.45,
        });
        return new THREE.Mesh(cardGeo, [
          cardEdgeMat,
          cardEdgeMat,
          cardEdgeMat,
          cardEdgeMat,
          faceMat,
          faceMat,
        ]);
      };

      const cardLeft = makeCard(cardTex1);
      cardLeft.position.set(-2.35, 0.25, -0.5);
      cardLeft.rotation.set(0.08, 0.42, 0.14);
      heroGroup.add(cardLeft);

      const cardRight = makeCard(cardTex2);
      cardRight.position.set(2.35, -0.15, -0.6);
      cardRight.rotation.set(-0.06, -0.46, -0.12);
      heroGroup.add(cardRight);

      const cardBack = makeCard(cardTex3);
      cardBack.position.set(0.2, 0.8, -2.1);
      cardBack.rotation.set(-0.12, 0.18, 0.06);
      heroGroup.add(cardBack);

      // 8. Soft radial contact shadow pedestal plane
      const shadowTex = createRadialShadowTexture();
      const shadowPlaneGeo = new THREE.PlaneGeometry(7.2, 7.2);
      const shadowPlaneMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: theme === 'dark' ? 0.65 : 0.25,
      });
      const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
      shadowPlane.rotation.x = -Math.PI / 2;
      shadowPlane.position.y = -2.15;
      scene.add(shadowPlane);

      // Instanced subtle atmospheric dust nodes (> 20 items via InstancedMesh)
      const nodeCount = 36;
      const nodeGeo = new THREE.OctahedronGeometry(0.045, 0);
      const nodeMat = new THREE.MeshStandardMaterial({
        color: 0x60a5fa,
        emissive: 0x3b82f6,
        emissiveIntensity: 0.4,
        roughness: 0.3,
        metalness: 0.6,
      });
      const instancedNodes = new THREE.InstancedMesh(nodeGeo, nodeMat, nodeCount);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < nodeCount; i++) {
        const angle = (i / nodeCount) * Math.PI * 2;
        const radius = 2.8 + (i % 5) * 0.65;
        dummy.position.set(
          Math.cos(angle) * radius,
          ((i % 7) - 3) * 0.72,
          Math.sin(angle) * radius - 1.5,
        );
        const s = 0.7 + (i % 4) * 0.25;
        dummy.scale.setScalar(s);
        dummy.rotation.set(i * 0.3, i * 0.5, 0);
        dummy.updateMatrix();
        instancedNodes.setMatrixAt(i, dummy.matrix);
      }
      instancedNodes.instanceMatrix.needsUpdate = true;
      instancedNodes.computeBoundingSphere();
      scene.add(instancedNodes);

      let frameId = 0;
      let disposed = false;
      const clock = new THREE.Clock();
      let pointerX = 0;
      let pointerY = 0;
      const speedScale = intensity === 'subtle' ? 0.42 : 1;

      const onPointerMove = (e: PointerEvent) => {
        pointerX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
        pointerY = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      };
      window.addEventListener('pointermove', onPointerMove, { passive: true });

      const onResize = () => {
        if (!container || disposed) return;
        const w = Math.max(1, container.clientWidth);
        const h = Math.max(1, container.clientHeight);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      const ro = new ResizeObserver(onResize);
      ro.observe(container);

      const afterDraw = (cb: () => void) => {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        if (!sync) {
          frameId = window.setTimeout(cb, 85);
          return;
        }
        const poll = () => {
          if (disposed) {
            gl.deleteSync(sync);
            return;
          }
          const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 8);
          } else {
            gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 85);
          }
        };
        frameId = window.setTimeout(poll, 8);
      };

      const tick = () => {
        if (disposed) return;
        const dt = Math.min(clock.getDelta(), 0.05);
        const t = clock.elapsedTime * speedScale;

        monolith.rotation.y += dt * 0.28 * speedScale;
        monolith.position.y = Math.sin(t * 0.9) * 0.14;
        coreMesh.rotation.y -= dt * 0.55 * speedScale;
        coreMesh.position.y = monolith.position.y;

        outerRing.rotation.z += dt * 0.2 * speedScale;
        innerRing.rotation.z -= dt * 0.28 * speedScale;

        cardLeft.position.y = 0.25 + Math.sin(t * 0.8 + 1.2) * 0.18;
        cardRight.position.y = -0.15 + Math.sin(t * 0.75 + 2.6) * 0.16;
        cardBack.position.y = 0.8 + Math.sin(t * 0.65 + 4.1) * 0.15;

        instancedNodes.rotation.y += dt * 0.06 * speedScale;

        _targetPos.set(pointerX * 0.65, 1.3 - pointerY * 0.35, 8.2);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, 3, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, 3, dt);
        camera.lookAt(0, 0.15, 0);

        renderer.render(scene, camera);

        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = window.requestAnimationFrame(tick);
        }
      };

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }
      tick();

      return () => {
        disposed = true;
        window.cancelAnimationFrame(frameId);
        window.clearTimeout(frameId);
        ro.disconnect();
        window.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);

        diamondGeo.dispose();
        coreGeo.dispose();
        outerRingGeo.dispose();
        innerRingGeo.dispose();
        cardGeo.dispose();
        shadowPlaneGeo.dispose();
        nodeGeo.dispose();
        cardTex1.dispose();
        cardTex2.dispose();
        cardTex3.dispose();
        shadowTex.dispose();
        envTex.dispose();
        obsidianMat.dispose();
        brushedGoldBlueMat.dispose();
        violetTrimMat.dispose();
        glassCoreMat.dispose();
        cardEdgeMat.dispose();
        shadowPlaneMat.dispose();
        nodeMat.dispose();
        renderer.dispose();
      };
    } catch {
      setFallback(true);
      return;
    }
  }, [theme, intensity]);

  if (intensity === 'off' || fallback) {
    return (
      <div
        className={`pointer-events-none fixed inset-0 -z-10 overflow-hidden ${className}`}
        aria-hidden="true"
      >
        <div
          className="absolute -top-32 left-1/2 -translate-x-1/2 h-[420px] w-[640px] rounded-full opacity-25 blur-3xl"
          style={{
            background:
              theme === 'dark'
                ? 'radial-gradient(circle, #3B82F6 0%, #6366F1 45%, transparent 72%)'
                : 'radial-gradient(circle, #93C5FD 0%, #C4B5FD 45%, transparent 72%)',
          }}
        />
      </div>
    );
  }

  return (
    <div
      className={`pointer-events-none fixed inset-0 -z-10 overflow-hidden ${className}`}
      aria-hidden="true"
    >
      <div ref={mountRef} className="w-full h-full opacity-85 dark:opacity-90" />
      <div
        className="absolute inset-0"
        style={{
          background:
            theme === 'dark'
              ? 'radial-gradient(circle at center, rgba(11,15,23,0.18) 0%, rgba(11,15,23,0.78) 72%, rgba(11,15,23,0.96) 100%)'
              : 'radial-gradient(circle at center, rgba(244,246,250,0.22) 0%, rgba(244,246,250,0.78) 72%, rgba(244,246,250,0.95) 100%)',
        }}
      />
    </div>
  );
}
