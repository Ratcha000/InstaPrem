/**
 * ฉาก 3D ของ hero: การ์ดโลโก้แอปเรียงเป็นวงแหวนลอยหมุน
 * ไฟล์นี้ถูก import แบบ dynamic เท่านั้น (three.js แยก chunk ไม่ถ่วงหน้าอื่น)
 */
import * as THREE from "three";

export type HeroItem = { key: string; image: string; href: string; label: string; color: string };

export type HeroScene = { dispose: () => void };

type Options = {
  container: HTMLElement;
  items: HeroItem[];
  onSelect: (href: string) => void;
  onReady: () => void;
  onHover: (label: string | null) => void;
  /** ผู้ใช้ตั้งค่าลดการเคลื่อนไหว: ยังหมุนวงแหวน แต่ไม่ลอยขึ้นลง/ไม่เร่งตามการเลื่อนหน้า */
  still?: boolean;
};

const CARD = 1.35;
const RADIUS_CARD = 0.3;
const BASE_TILT = 0.42; // เอียงวงแหวนให้เห็นเป็นวงรีมีมิติ

function roundedRect(w: number, h: number, r: number) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** UV ของหน้าการ์ด = 0..1 ทั้งแผ่น (ค่าเริ่มต้นของ three ใช้พิกัดโลก) */
const cardUV = {
  generateTopUV(_g: THREE.ExtrudeGeometry, v: number[], a: number, b: number, c: number) {
    const uv = (i: number) => new THREE.Vector2(v[i * 3] / CARD + 0.5, v[i * 3 + 1] / CARD + 0.5);
    return [uv(a), uv(b), uv(c)];
  },
  generateSideWallUV() {
    const z = new THREE.Vector2(0, 0);
    return [z, z, z, z];
  },
};

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.35, "rgba(255,255,255,0.35)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createHeroScene({ container, items, onSelect, onReady, onHover, still = false }: Options): HeroScene {
  const mobile = container.clientWidth < 640;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // คงสีโลโก้ให้ตรงแบรนด์
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.display = "block";
  renderer.domElement.style.touchAction = "pan-y";
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);

  // แสง: นุ่มรอบตัว + ไฮไลต์บนผิวเคลือบ + ขอบสีม่วง/ชมพู
  scene.add(new THREE.AmbientLight(0xffffff, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 0.9);
  key.position.set(3, 5, 8);
  scene.add(key);
  const violet = new THREE.PointLight(0x8b5cf6, 30, 20);
  violet.position.set(-5, 1, 3);
  scene.add(violet);
  const pink = new THREE.PointLight(0xf472b6, 24, 20);
  pink.position.set(5, -2, 3);
  scene.add(pink);

  // วงแหวนเอียง
  const tilt = new THREE.Group();
  tilt.rotation.set(BASE_TILT, 0, 0.12);
  scene.add(tilt);
  const ring = new THREE.Group();
  tilt.add(ring);

  const count = Math.min(items.length, mobile ? 6 : 9);
  const radius = mobile ? 2.55 : 3.3;
  const loader = new THREE.TextureLoader();
  const textures = new Map<string, THREE.Texture>();
  const disposables: { dispose: () => void }[] = [];

  const geometry = new THREE.ExtrudeGeometry(roundedRect(CARD, CARD, RADIUS_CARD), {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 3,
    curveSegments: 10,
    UVGenerator: cardUV as unknown as THREE.UVGenerator,
  });
  geometry.translate(0, 0, -0.03);
  disposables.push(geometry);
  const edgeMaterial = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.25, clearcoat: 1, transparent: true });
  disposables.push(edgeMaterial);
  const glowTex = glowTexture();
  disposables.push(glowTex);

  let pending = 0;
  const cards: { mesh: THREE.Mesh; glow: THREE.Sprite; item: HeroItem; phase: number; scale: number }[] = [];

  for (let i = 0; i < count; i++) {
    const item = items[i];
    let tex = textures.get(item.image);
    if (!tex) {
      pending++;
      tex = loader.load(
        item.image,
        () => {
          pending--;
          if (pending === 0) firstFrame();
        },
        undefined,
        () => {
          pending--;
          if (pending === 0) firstFrame();
        },
      );
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      textures.set(item.image, tex);
      disposables.push(tex);
    }
    const face = mobile
      ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, transparent: true })
      : new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12, transparent: true });
    disposables.push(face);
    const mesh = new THREE.Mesh(geometry, [face, edgeMaterial]);
    const angle = (i / count) * Math.PI * 2;
    mesh.position.set(Math.sin(angle) * radius, 0, Math.cos(angle) * radius);
    mesh.rotation.y = angle;
    mesh.userData.index = i;
    mesh.userData.angle = angle;
    ring.add(mesh);

    const glowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(item.color),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(glowMat);
    const glow = new THREE.Sprite(glowMat);
    glow.scale.setScalar(CARD * 2.4);
    glow.position.copy(mesh.position).multiplyScalar(0.94);
    ring.add(glow);
    cards.push({ mesh, glow, item, phase: i * 1.7, scale: 1 });
  }

  // อนุภาคเป็นฉากหลัง
  const pCount = mobile ? 220 : 480;
  const pos = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    const r = 5 + Math.random() * 9;
    const t = Math.random() * Math.PI * 2;
    const p = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = r * Math.sin(p) * Math.cos(t);
    pos[i * 3 + 1] = r * Math.sin(p) * Math.sin(t) * 0.6;
    pos[i * 3 + 2] = r * Math.cos(p) - 4;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const pMat = new THREE.PointsMaterial({ color: 0xc4b5fd, size: 0.045, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, map: glowTex });
  const points = new THREE.Points(pGeo, pMat);
  scene.add(points);
  disposables.push(pGeo, pMat);

  /* ------------------------------ interaction ------------------------------ */
  const pointer = new THREE.Vector2(-10, -10);
  const target = { x: 0, y: 0 };
  const current = { x: 0, y: 0 };
  const cruise = 0.16; // rad/s — หมุนเองเสมอ (เจ้าของร้านต้องการ แม้ผู้ใช้ตั้งลดการเคลื่อนไหว)
  let spin = 0.3;
  let velocity = cruise;
  let dragging = false;
  let dragX = 0;
  let dragDist = 0;
  let scrollBoost = 0;
  let lastScroll = window.scrollY;
  let hovered: number | null = null;
  const raycaster = new THREE.Raycaster();

  const rectOf = () => renderer.domElement.getBoundingClientRect();
  const onPointerMove = (e: PointerEvent) => {
    const r = rectOf();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = -((e.clientY - r.top) / r.height) * 2 + 1;
    pointer.set(nx, ny);
    target.x = ny * 0.18;
    target.y = nx * 0.3;
    if (dragging) {
      const dx = e.clientX - dragX;
      dragX = e.clientX;
      dragDist += Math.abs(dx);
      spin += dx * 0.006;
      velocity = dx * 0.25;
    }
  };
  const onPointerDown = (e: PointerEvent) => {
    onPointerMove(e);
    dragging = true;
    dragX = e.clientX;
    dragDist = 0;
  };
  const onPointerUp = () => {
    if (dragging && dragDist < 6) {
      // แตะบนจอสัมผัส: ไม่มี hover มาก่อน จึงยิง ray ตอนปล่อยนิ้วเลย
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(cards.map((c) => c.mesh), false)[0];
      if (hit) onSelect(cards[hit.object.userData.index as number].item.href);
    }
    dragging = false;
  };
  const onPointerLeave = () => {
    pointer.set(-10, -10);
    target.x = target.y = 0;
    dragging = false;
  };
  const onScroll = () => {
    const y = window.scrollY;
    if (!still) scrollBoost += (y - lastScroll) * 0.004;
    lastScroll = y;
  };
  const el = renderer.domElement;
  el.addEventListener("pointermove", onPointerMove);
  el.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointerup", onPointerUp);
  el.addEventListener("pointerleave", onPointerLeave);
  window.addEventListener("scroll", onScroll, { passive: true });

  /* -------------------------------- sizing -------------------------------- */
  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // ถอยกล้องให้วงแหวน (รัศมี + ครึ่งการ์ด) พอดีทั้งแนวกว้างและแนวสูง
    const halfV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const extent = radius + CARD * 0.75;
    const zW = extent / (halfV * camera.aspect) + radius * 0.35;
    const zH = (extent * 0.62) / halfV + radius * 0.35;
    camera.position.set(0, 0.3, Math.max(zW, zH, 8));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  /* --------------------------------- loop --------------------------------- */
  let raf = 0;
  let running = false;
  let visible = true;
  let started = false;
  let last = performance.now();
  let elapsed = 0;

  const frame = () => {
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    elapsed += dt;
    const t = elapsed;

    // ความเร็วกลับสู่ค่าปกติอย่างนุ่มนวล + เลื่อนหน้าจอช่วยหมุน
    if (!dragging) {
      velocity += (cruise - velocity) * Math.min(1, dt * 1.5);
      spin += velocity * dt;
    }
    scrollBoost *= 0.92;
    spin += scrollBoost * dt * 6;
    ring.rotation.y = spin;

    current.x += (target.x - current.x) * Math.min(1, dt * 3);
    current.y += (target.y - current.y) * Math.min(1, dt * 3);
    tilt.rotation.x = BASE_TILT + current.x;
    tilt.rotation.y = current.y;

    // ชี้ที่การ์ด
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(cards.map((c) => c.mesh), false)[0];
    const idx = hit ? (hit.object.userData.index as number) : null;
    if (idx !== hovered) {
      hovered = idx;
      el.style.cursor = idx != null ? "pointer" : "grab";
      onHover(idx != null ? cards[idx].item.label : null);
    }

    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const targetScale = hovered === i ? 1.16 : 1;
      c.scale += (targetScale - c.scale) * Math.min(1, dt * 8);
      c.mesh.scale.setScalar(c.scale);
      const bob = still ? 0 : Math.sin(t * 0.9 + c.phase) * 0.14;
      c.mesh.position.y = bob;
      c.glow.position.y = bob;
      c.mesh.rotation.z = still ? 0 : Math.sin(t * 0.6 + c.phase) * 0.05;
      // หันหน้าการ์ดเข้าหากล้องเสมอ (ไม่เห็นด้านหลังกลับด้าน) แต่ยังเอียงตามตำแหน่งในวงแหวนเล็กน้อย
      const world = (c.mesh.userData.angle as number) + spin;
      c.mesh.rotation.y = -spin - tilt.rotation.y + Math.sin(world) * 0.35;
      (c.glow.material as THREE.SpriteMaterial).opacity = (hovered === i ? 0.95 : 0.5) + (still ? 0 : Math.sin(t * 1.3 + c.phase) * 0.08);
    }
    if (!still) {
      points.rotation.y = t * 0.02;
      points.rotation.x = Math.sin(t * 0.1) * 0.05;
    }

    // เลื่อนลง → กล้องถอยเล็กน้อย
    const progress = Math.min(1, window.scrollY / Math.max(1, container.clientHeight));
    camera.position.y = 0.3 - progress * 0.6;
    camera.lookAt(0, 0, 0);

    renderer.render(scene, camera);
  };

  const start = () => {
    if (running || !visible || document.hidden || !started) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };
  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };
  function firstFrame() {
    if (started) return;
    started = true;
    renderer.render(scene, camera);
    onReady();
    start();
  }
  if (pending === 0) firstFrame();
  // กันกรณีรูปโหลดช้า: เริ่มเล่นภายใน 2.5 วินาทีเสมอ
  const failSafe = window.setTimeout(firstFrame, 2500);

  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) start();
    else stop();
  });
  io.observe(container);
  const onVisibility = () => (document.hidden ? stop() : start());
  document.addEventListener("visibilitychange", onVisibility);

  return {
    dispose() {
      stop();
      window.clearTimeout(failSafe);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("scroll", onScroll);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      el.remove();
    },
  };
}
