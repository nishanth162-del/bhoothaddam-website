import { useEffect, useRef } from 'react';
import * as THREE from 'three';

// The Bhoothaddam lens: a glass magnifier that zooms in on load, with a hidden "system" inside it.
function mount(host: HTMLElement): () => void {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let r: THREE.WebGLRenderer;
  try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { return () => {}; }
  r.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.appendChild(r.domElement);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  scene.add(new THREE.AmbientLight(0xffffff, 0.7));
  const pl = new THREE.PointLight(0xfbbf24, 70, 0, 2); pl.position.set(3, 3, 5); scene.add(pl);

  const lens = new THREE.Group(); scene.add(lens);
  const amber = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.7, roughness: 0.3, emissive: 0x442b00 });
  lens.add(new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.11, 24, 96), amber));
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.8, 24), amber);
  handle.position.set(1.77, -1.77, 0); handle.rotation.z = Math.PI / 4; lens.add(handle);
  lens.add(new THREE.Mesh(new THREE.CircleGeometry(1.6, 64),
    new THREE.MeshBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.12, depthWrite: false })));

  const cloud = (n: number, rad: number, color: number, size: number) => {
    const g = new THREE.BufferGeometry(); const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * 6.283, s = Math.sqrt(1 - u * u), rr = rad * Math.cbrt(Math.random());
      a[i * 3] = rr * s * Math.cos(th); a[i * 3 + 1] = rr * s * Math.sin(th); a[i * 3 + 2] = rr * u;
    }
    g.setAttribute('position', new THREE.BufferAttribute(a, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ color, size, transparent: true, opacity: 0.9, depthWrite: false }));
  };
  const inner = new THREE.Group(); lens.add(inner);
  inner.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 1),
    new THREE.MeshBasicMaterial({ color: 0x34d399, wireframe: true, transparent: true, opacity: 0.8 })));
  inner.add(cloud(350, 1.3, 0xa78bfa, 0.04));
  const dust = cloud(500, 9, 0xfbbf24, 0.025); scene.add(dust);

  let aspect = 1;
  const resize = () => {
    const w = host.clientWidth || 1, h = host.clientHeight || 1; aspect = w / h;
    r.setSize(w, h); cam.aspect = aspect; cam.position.z = aspect < 1 ? 15 : 11; cam.updateProjectionMatrix();
    if (reduce) r.render(scene, cam);
  };
  const ro = new ResizeObserver(resize); ro.observe(host); resize();

  let px = 0, py = 0;
  const move = (e: PointerEvent) => { px = (e.clientX / innerWidth - 0.5) * 2; py = (e.clientY / innerHeight - 0.5) * 2; };
  addEventListener('pointermove', move);

  let visible = true;
  const io = new IntersectionObserver((e) => { visible = e[0].isIntersecting; }); io.observe(host);

  const t0 = performance.now(); let raf = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    if (!visible || document.hidden) return;
    const t = (performance.now() - t0) / 1000;
    const k = reduce ? 1 : Math.min(t / 2.2, 1), e = 1 - Math.pow(1 - k, 3); // ease-out zoom-in
    lens.scale.setScalar((aspect < 1 ? 0.62 : 1) * (0.2 + 0.8 * e));
    inner.scale.setScalar(0.3 + 0.7 * e);
    lens.position.set(aspect < 1 ? 0 : 2.6, aspect < 1 ? -4.6 : 0.2 + Math.sin(t) * 0.1, 0);
    lens.rotation.y += ((px * 0.35) - lens.rotation.y) * 0.05;
    lens.rotation.x += ((py * 0.25) - lens.rotation.x) * 0.05;
    inner.rotation.y = t * 0.5; inner.rotation.x = t * 0.25; dust.rotation.y = t * 0.02;
    r.render(scene, cam);
  };
  frame();
  if (reduce) cancelAnimationFrame(raf);

  return () => {
    cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); removeEventListener('pointermove', move);
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
    });
    r.dispose(); r.domElement.remove();
  };
}

export default function Hero3D() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => (ref.current ? mount(ref.current) : undefined), []);
  return <div ref={ref} className="hero-canvas" aria-hidden="true" />;
}
