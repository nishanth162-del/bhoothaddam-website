import { useEffect, useRef } from 'react';
import * as THREE from 'three';

// The "inside view": a slowly turning hidden system. It only shows through the lens (see LensStage).
function mount(host: HTMLElement): () => void {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let r: THREE.WebGLRenderer;
  try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { return () => {}; }
  r.setPixelRatio(Math.min(devicePixelRatio, 2)); host.appendChild(r.domElement);
  const scene = new THREE.Scene(); const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 50); cam.position.z = 7;
  const cloud = (n: number, rad: number, color: number, size: number) => {
    const g = new THREE.BufferGeometry(); const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * 6.283, s = Math.sqrt(1 - u * u), rr = rad * Math.cbrt(Math.random());
      a[i * 3] = rr * s * Math.cos(th); a[i * 3 + 1] = rr * s * Math.sin(th); a[i * 3 + 2] = rr * u;
    }
    g.setAttribute('position', new THREE.BufferAttribute(a, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ color, size, transparent: true, opacity: 0.85, depthWrite: false }));
  };
  const grp = new THREE.Group(); scene.add(grp);
  grp.add(cloud(420, 4.2, 0xa78bfa, 0.045), cloud(160, 3.4, 0x34d399, 0.06));
  const wire = (rad: number, color: number) => new THREE.Mesh(new THREE.IcosahedronGeometry(rad, 1), new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.35 }));
  grp.add(wire(2.2, 0x34d399), wire(3.4, 0x7c3aed));
  const resize = () => { const w = host.clientWidth || 1, h = host.clientHeight || 1; r.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); if (reduce) r.render(scene, cam); };
  const ro = new ResizeObserver(resize); ro.observe(host); resize();
  let visible = true; const io = new IntersectionObserver((e) => { visible = e[0].isIntersecting; }); io.observe(host);
  const t0 = performance.now(); let raf = 0;
  const frame = () => { raf = requestAnimationFrame(frame); if (!visible || document.hidden) return; const t = (performance.now() - t0) / 1000; grp.rotation.y = t * 0.15; grp.rotation.x = Math.sin(t * 0.2) * 0.3; r.render(scene, cam); };
  frame(); if (reduce) cancelAnimationFrame(raf);
  return () => {
    cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
    scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); const mat = m.material as THREE.Material | THREE.Material[] | undefined; (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose()); });
    r.dispose(); r.domElement.remove();
  };
}
export default function Inside3D() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => (ref.current ? mount(ref.current) : undefined), []);
  return <div ref={ref} className="inside-3d" aria-hidden="true" />;
}
