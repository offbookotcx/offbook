"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

function createSatinGrainTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const grain = 122 + Math.floor(Math.random() * 14);
    data[i] = grain;
    data[i + 1] = grain;
    data[i + 2] = grain;
    data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 4);
  return texture;
}

export function Abstract3DScene() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      return;
    }

    const maxDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(maxDpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      38,
      window.innerWidth / Math.max(window.innerHeight, 1),
      0.1,
      100
    );
    camera.position.set(0, 0, 14.5);

    // Airy Luminous Twilight lighting: bright lavender hemisphere + vibrant violet/orchid rims
    const hemi = new THREE.HemisphereLight(0xede9fe, 0x3b2a6e, 1.4);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xf5f3ff, 1.75);
    keyLight.position.set(7, 9, 10);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(0xa78bfa, 42, 42, 1.45);
    rimLight.position.set(-8, 4, 6);
    scene.add(rimLight);

    const orchidLight = new THREE.PointLight(0xf0abfc, 34, 40, 1.45);
    orchidLight.position.set(8, -5, 7);
    scene.add(orchidLight);

    const grainTex = createSatinGrainTexture();

    // 1. Airy Sculptural Orchid Torus (far upper-right outer frame)
    const torusGeo = new THREE.TorusGeometry(2.35, 0.76, 44, 96);
    const torusMat = new THREE.MeshPhysicalMaterial({
      color: 0xc084fc,
      emissive: 0xd946ef,
      emissiveIntensity: 0.3,
      roughness: 0.28,
      metalness: 0.14,
      clearcoat: 0.8,
      clearcoatRoughness: 0.2,
      transparent: true,
      opacity: 0.76,
      bumpMap: grainTex ?? undefined,
      bumpScale: 0.015,
    });
    const orchidTorus = new THREE.Mesh(torusGeo, torusMat);
    orchidTorus.position.set(6.7, 2.5, -2.2);
    orchidTorus.rotation.set(0.65, -0.45, 0.25);
    scene.add(orchidTorus);

    // 2. Floating Periwinkle-Orchid Curved Arc (far upper-left outer frame)
    const arcGeo = new THREE.TorusGeometry(1.95, 0.44, 36, 84, Math.PI * 1.18);
    const arcMat = new THREE.MeshPhysicalMaterial({
      color: 0x818cf8,
      emissive: 0xf472b6,
      emissiveIntensity: 0.26,
      roughness: 0.16,
      metalness: 0.2,
      clearcoat: 0.95,
      clearcoatRoughness: 0.12,
      transparent: true,
      opacity: 0.72,
    });
    const bubblegumArc = new THREE.Mesh(arcGeo, arcMat);
    bubblegumArc.position.set(-6.9, 2.7, -2.7);
    bubblegumArc.rotation.set(0.45, 0.65, 2.15);
    scene.add(bubblegumArc);

    // 3. Luminous Lavender Sculpted Double-Tier Cone (far mid-right outer frame)
    const coneGroup = new THREE.Group();
    const coneTopGeo = new THREE.ConeGeometry(1.05, 2.1, 48);
    const coneTopMat = new THREE.MeshPhysicalMaterial({
      color: 0xa78bfa,
      emissive: 0x9333ea,
      emissiveIntensity: 0.34,
      roughness: 0.18,
      metalness: 0.22,
      iridescence: 0.9,
      iridescenceIOR: 1.38,
      clearcoat: 0.92,
      transparent: true,
      opacity: 0.74,
    });
    const coneTop = new THREE.Mesh(coneTopGeo, coneTopMat);
    coneTop.position.y = 0.88;

    const coneBaseGeo = new THREE.CylinderGeometry(1.12, 1.58, 1.15, 48);
    const coneBaseMat = new THREE.MeshPhysicalMaterial({
      color: 0x6366f1,
      emissive: 0x8b5cf6,
      emissiveIntensity: 0.26,
      roughness: 0.24,
      metalness: 0.2,
      clearcoat: 0.8,
      transparent: true,
      opacity: 0.72,
    });
    const coneBase = new THREE.Mesh(coneBaseGeo, coneBaseMat);
    coneBase.position.y = -0.68;

    coneGroup.add(coneTop, coneBase);
    coneGroup.position.set(7.1, -3.1, -2.5);
    coneGroup.rotation.set(0.28, 0.4, -0.32);
    scene.add(coneGroup);

    // 4. Soft Periwinkle-Lavender Iridescent Sphere (far lower-left outer frame)
    const sphereGeo = new THREE.SphereGeometry(2.15, 56, 56);
    const sphereMat = new THREE.MeshPhysicalMaterial({
      color: 0x818cf8,
      emissive: 0xc084fc,
      emissiveIntensity: 0.28,
      roughness: 0.2,
      metalness: 0.18,
      iridescence: 0.85,
      iridescenceIOR: 1.32,
      clearcoat: 0.92,
      clearcoatRoughness: 0.14,
      transparent: true,
      opacity: 0.7,
    });
    const pearlSphere = new THREE.Mesh(sphereGeo, sphereMat);
    pearlSphere.position.set(-6.6, -3.6, -2.7);
    scene.add(pearlSphere);

    const updateLayout = () => {
      const w = window.innerWidth;
      const h = Math.max(window.innerHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      const scale = w < 640 ? 0.58 : w < 1024 ? 0.78 : 0.98;
      orchidTorus.scale.setScalar(scale);
      bubblegumArc.scale.setScalar(scale);
      coneGroup.scale.setScalar(scale);
      pearlSphere.scale.setScalar(scale);
    };
    updateLayout();

    let targetPointerX = 0;
    let targetPointerY = 0;
    let smoothPointerX = 0;
    let smoothPointerY = 0;
    let smoothScroll = 0;

    const onPointerMove = (e: PointerEvent) => {
      targetPointerX = (e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2;
      targetPointerY = (e.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2;
    };

    window.addEventListener("resize", updateLayout);
    if (!prefersReducedMotion) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
    }

    let rafId = 0;
    const clock = new THREE.Clock();

    const renderFrame = () => {
      const t = clock.getElapsedTime();
      const maxScroll = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight
      );
      const targetScroll = Math.min(1, Math.max(0, window.scrollY / maxScroll));

      smoothPointerX += (targetPointerX - smoothPointerX) * 0.05;
      smoothPointerY += (targetPointerY - smoothPointerY) * 0.05;
      smoothScroll += (targetScroll - smoothScroll) * 0.07;

      const aspect = Math.max(0.65, Math.min(2.4, camera.aspect));
      const xEdge =
        window.innerWidth < 640
          ? 3.4
          : Math.max(5.8, Math.min(8.1, aspect * 4.35));

      orchidTorus.position.x = xEdge + 0.25 + smoothPointerX * 0.42;
      orchidTorus.position.y =
        2.45 + Math.sin(t * 0.55) * 0.25 + smoothScroll * 2.5 - smoothPointerY * 0.28;
      orchidTorus.rotation.x = 0.65 + t * 0.14 + smoothScroll * 0.9;
      orchidTorus.rotation.y = -0.45 + t * 0.1 + smoothPointerX * 0.25;

      bubblegumArc.position.x = -xEdge - 0.4 + smoothPointerX * 0.34;
      bubblegumArc.position.y =
        2.7 + Math.cos(t * 0.5) * 0.22 + smoothScroll * 1.9 - smoothPointerY * 0.24;
      bubblegumArc.rotation.z = 2.15 + Math.sin(t * 0.35) * 0.18 - smoothScroll * 0.8;
      bubblegumArc.rotation.y = 0.65 + t * 0.12;

      coneGroup.position.x = xEdge + 0.5 - smoothPointerX * 0.36;
      coneGroup.position.y =
        -3.1 + Math.sin(t * 0.6 + 1.4) * 0.24 + smoothScroll * 4.2 + smoothPointerY * 0.22;
      coneGroup.rotation.y = 0.4 + t * 0.2 + smoothScroll * 1.1;
      coneGroup.rotation.z = -0.32 + Math.sin(t * 0.45) * 0.08;

      pearlSphere.position.x = -xEdge - 0.15 - smoothPointerX * 0.38;
      pearlSphere.position.y =
        -3.75 + Math.cos(t * 0.48 + 0.8) * 0.28 + smoothScroll * 4.6 + smoothPointerY * 0.26;
      pearlSphere.rotation.y = t * 0.12;

      renderer.render(scene, camera);

      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", updateLayout);
      window.removeEventListener("pointermove", onPointerMove);
      torusGeo.dispose();
      torusMat.dispose();
      arcGeo.dispose();
      arcMat.dispose();
      coneTopGeo.dispose();
      coneTopMat.dispose();
      coneBaseGeo.dispose();
      coneBaseMat.dispose();
      sphereGeo.dispose();
      sphereMat.dispose();
      grainTex?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden opacity-90"
    />
  );
}
