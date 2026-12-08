import * as T from '/vendor/three.module.js';

const wood = 0x574035, linen = 0x879482;
const clamp = T.MathUtils.clamp;
const materials = new Map();
const material = (color) => {
  if (!materials.has(color)) materials.set(color, new T.MeshStandardMaterial({ color, roughness: .8 }));
  return materials.get(color);
};
const box = new T.BoxGeometry(1, 1, 1);
const ball = new T.SphereGeometry(1, 24, 16);
const tube = new T.CylinderGeometry(1, 1, 1, 16);
const coatShape = new T.LatheGeometry([
  [0, -.04], [.13, -.04], [.167, .015], [.158, .14], [.178, .29], [.194, .365], [.166, .413], [.091, .445], [0, .457],
].map(([r, y]) => new T.Vector2(r, y)), 32);
const down = new T.Vector3(0, -1, 0);
const gait = new T.Quaternion(), angle = new T.Euler();

function mesh(parent, geometry, mat, x, y, z, sx, sy, sz) {
  const item = new T.Mesh(geometry, mat);
  item.position.set(x, y, z);
  item.scale.set(sx, sy, sz);
  parent.add(item);
  return item;
}

function studioCharacter(parent, coatColor, skinColor) {
  const root = new T.Group(); parent.add(root);
  const coat = material(coatColor), skin = material(skinColor), trousers = material(0x343b37), hair = material(0x241e1b);
  const shoe = material(0x282723), collar = material(0xaba99b);
  const hip = new T.Group(); root.add(hip);
  const torso = new T.Group(); hip.add(torso);
  mesh(torso, coatShape, coat, 0, .014, .011, 1, 1, .62);
  mesh(torso, tube, skin, 0, .478, .001, .055, .13, .051);
  const neckline = mesh(torso, tube, collar, 0, .455, .001, .079, .026, .068);
  neckline.rotation.x = .1;
  const head = new T.Group(); head.position.set(0, .598, .008); torso.add(head);
  mesh(head, ball, skin, 0, -.005, .008, .091, .12, .09);
  mesh(head, ball, skin, 0, -.037, .049, .074, .079, .053);
  const cap = mesh(head, ball, hair, 0, .047, -.016, .095, .083, .093); cap.rotation.x = .24;
  mesh(head, ball, hair, 0, -.001, -.065, .087, .085, .048);
  mesh(head, ball, skin, 0, -.018, .095, .018, .026, .022);
  for (const sign of [-1, 1]) {
    mesh(head, ball, skin, sign * .089, -.015, .008, .014, .025, .021);
    mesh(head, ball, hair, sign * .035, .004, .087, .015, .003, .003);
  }
  const limbs = [-1, 1].map((sign) => {
    const arm = new T.Group(), elbow = new T.Group(), leg = new T.Group(), knee = new T.Group();
    arm.position.set(sign * .174, .365, 0); torso.add(arm);
    mesh(arm, ball, coat, 0, -.122, 0, .069, .185, .071);
    elbow.position.y = -.267; arm.add(elbow);
    mesh(elbow, ball, coat, 0, -.097, 0, .055, .143, .055);
    mesh(elbow, ball, skin, 0, -.234, .009, .039, .061, .028);
    leg.position.set(sign * .09, -.025, 0); hip.add(leg);
    mesh(leg, ball, trousers, 0, -.192, 0, .083, .248, .086);
    knee.position.y = -.398; leg.add(knee);
    mesh(knee, ball, trousers, 0, -.172, 0, .07, .237, .075);
    mesh(knee, ball, shoe, 0, -.416, .047, .069, .044, .125);
    const foldedThigh = new T.Quaternion().setFromUnitVectors(down, new T.Vector3(sign * .27, -.14, .265).normalize());
    const foldedShin = foldedThigh.clone().invert().multiply(new T.Quaternion().setFromUnitVectors(down, new T.Vector3(-sign * .39, -.083, .113).normalize()));
    return { arm, elbow, leg, knee, sign, foldedThigh, foldedShin };
  });
  function pose(time, speed, seated, practice, alpha) {
    const t = seated ? 1 : 0;
    const step = Math.sin(time * 8.5) * speed;
    hip.position.y = T.MathUtils.lerp(hip.position.y, .878 + Math.abs(step) * .018 - .464 * t, alpha);
    torso.rotation.x = T.MathUtils.lerp(torso.rotation.x, t * .08 + speed * .05, alpha);
    torso.rotation.z = T.MathUtils.lerp(torso.rotation.z, step * .027, alpha);
    for (const { arm, elbow, leg, knee, sign, foldedThigh, foldedShin } of limbs) {
      const sweep = practice ? Math.sin(time * .81 + sign * .6) : 0;
      arm.rotation.x = T.MathUtils.lerp(arm.rotation.x, t * (-.61 - (practice ? .47 + sweep * .22 : 0)) - step * sign * .33, alpha);
      arm.rotation.z = T.MathUtils.lerp(arm.rotation.z, sign * (t ? .28 + (practice ? .43 + sweep * .24 : 0) : .09), alpha);
      elbow.rotation.x = T.MathUtils.lerp(elbow.rotation.x, t ? -.72 - (practice ? .31 + sweep * .28 : 0) : -.16, alpha);
      leg.quaternion.slerp(t ? foldedThigh : gait.setFromEuler(angle.set(sign * step * .53, 0, 0)), alpha);
      knee.quaternion.slerp(t ? foldedShin : gait.setFromEuler(angle.set(Math.max(0, sign * -step) * .56, 0, 0)), alpha);
    }
  }
  pose(0, 0, false, false, 1);
  return { root, pose };
}

export function createStudio({ canvas, onSelect, onReserve, onError }) {
  let renderer;
  try { renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' }); }
  catch { onError(); return null; }
  canvas.addEventListener('webglcontextlost', onError);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14;
  const scene = new T.Scene();
  scene.background = new T.Color(0xabb1a3);
  scene.fog = new T.FogExp2(0xc2bba3, .017);
  const camera = new T.PerspectiveCamera(53, 1, .075, 185);
  scene.add(new T.HemisphereLight(0xfff0cb, 0x65796e, 2));
  const sunlight = new T.DirectionalLight(0xffdfad, 2.55);
  sunlight.position.set(-16, 16, -14); scene.add(sunlight);
  const rim = new T.DirectionalLight(0xd8e9e3, .65); rim.position.set(11, 7, 16); scene.add(rim);

  const grain = document.createElement('canvas'); grain.width = 128; grain.height = 384;
  const paint = grain.getContext('2d');
  paint.fillStyle = '#bc9f80'; paint.fillRect(0, 0, 128, 384);
  for (let i = 0; i < 130; i++) {
    const x = (i * 997) % 128, wave = 2 + i % 7;
    paint.strokeStyle = i % 3 ? '#604c361f' : '#e5c9a82b';
    paint.beginPath(); paint.moveTo(x, 0); paint.bezierCurveTo(x + wave, 110, x - wave, 260, x + 1, 384); paint.stroke();
  }
  const floorMap = new T.CanvasTexture(grain); floorMap.colorSpace = T.SRGBColorSpace;
  floorMap.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const floor = new T.MeshStandardMaterial({ color: 0xd4ae88, map: floorMap, roughness: .87 }), edge = material(0x594337), trim = material(wood), stone = material(0x607469);
  const wall = material(0xb39a77), panel = material(0x85634a);
  mesh(scene, box, stone, 0, -.63, -2, 150, .9, 145);
  mesh(scene, box, edge, 0, -.15, 0, 26.4, .3, 29.5);
  const boards = new T.InstancedMesh(box, floor, 270);
  const obj = new T.Object3D();
  for (let i = 0; i < 270; i++) {
    obj.position.set((i % 30 - 14.5) * .87, .009, (Math.floor(i / 30) - 4) * 3.25);
    obj.scale.set(.862, .022, 3.237); obj.updateMatrix(); boards.setMatrixAt(i, obj.matrix);
    boards.setColorAt(i, new T.Color().setScalar(.79 + ((i * 197) % 31) / 185));
  }
  scene.add(boards);
  for (const x of [-12.5, 12.5]) {
    for (const z of [-12.9, -7.1, -1.3, 4.5, 10.3, 13.8]) {
      mesh(scene, box, trim, x, 3.18, z, .42, 6.37, .42);
      mesh(scene, box, panel, x, .27, z, .58, .51, .58);
      mesh(scene, box, trim, x, 4.95, z, .7, .14, .7);
    }
    mesh(scene, box, trim, x, 5.26, .45, .49, .27, 27.5);
    mesh(scene, box, trim, x, .92, .38, .21, .12, 26.9);
    for (let z = -12.5; z <= 13; z += .54) mesh(scene, box, panel, x, .56, z, .07, .68, .065);
    for (const z of [-7.1, 4.5]) {
      mesh(scene, box, trim, x * .93, 4.38, z, .025, 1.73, .025);
      const lamp = new T.MeshStandardMaterial({ color: 0xffd6a0, emissive: 0xe79c48, emissiveIntensity: .6 });
      mesh(scene, box, lamp, x * .93, 3.35, z, .34, .43, .34);
      mesh(scene, box, trim, x * .93, 3.58, z, .41, .05, .41);
      mesh(scene, box, trim, x * .93, 3.12, z, .39, .045, .39);
    }
  }
  for (let z = -13; z <= 14; z += 2.72) mesh(scene, box, trim, 0, 5.78, z, 26.6, .35, .2);
  for (const sign of [-1, 1]) {
    const roof = mesh(scene, box, material(0x3f352e), sign * 7.1, 6.91, .22, 15.4, .22, 29.5);
    roof.rotation.z = -sign * .185;
    mesh(scene, box, wall, sign * 8.55, 2.62, -13.2, 7, 5.24, .23);
    for (let x = 5.8; x < 12; x += .44) mesh(scene, box, trim, sign * x, 2.7, -13.01, .042, 4.22, .07);
    mesh(scene, box, trim, sign * 8.68, 4.74, -13, 7.2, .14, .24);
  }
  mesh(scene, box, trim, 0, 4.85, -13.2, 10.3, .33, .42);
  mesh(scene, box, edge, 0, .115, -11.9, 10.3, .23, 2.75);
  mesh(scene, box, material(0xbe9b67), 0, .25, -12, 9.9, .05, 2.53);
  for (const x of [-3.8, 3.8]) {
    mesh(scene, tube, trim, x, .56, -12.3, .19, .58, .19);
    mesh(scene, ball, material(0x5d8074), x, .96, -12.3, .24, .34, .24);
    mesh(scene, ball, material(0xbb9460), x, 1.26, -12.3, .065, .07, .065);
  }
  for (const [i, color] of [0x78918a, 0x687f74, 0x4c6b61, 0x3c5f55].entries()) {
    const ridge = new T.Shape(); ridge.moveTo(-140, -8);
    for (let j = 0; j <= 100; j++) {
      const x = -140 + j * 2.8;
      const y = 4 + i * .5 + Math.sin(x * .055 + i * 2) * (2.5 + i) + Math.sin(x * .119 - i) * 1.22 + Math.cos(x * .234) * .67;
      ridge.lineTo(x, y);
    }
    ridge.lineTo(140, -8); ridge.closePath();
    mesh(scene, new T.ShapeGeometry(ridge), new T.MeshBasicMaterial({ color, side: T.DoubleSide }), 0, 0, -90 + i * 15, 1, 1, 1);
  }
  const sun = new T.Mesh(new T.CircleGeometry(5.8, 48), new T.MeshBasicMaterial({ color: 0xf2c392, fog: false }));
  sun.position.set(-23, 17, -94); scene.add(sun);

  const pad = new T.CylinderGeometry(.68, .74, .09, 24);
  const pads = new T.InstancedMesh(pad, material(0xffffff), 100);
  const borders = new T.InstancedMesh(new T.CylinderGeometry(.77, .77, .03, 24), material(0x554031), 100);
  const zones = [0x707e62, 0x798875, 0x746954, 0x8a6d50];
  const mark = new T.InstancedMesh(new T.TorusGeometry(.59, .012, 5, 24), material(0xd1bc93), 100);
  const spots = Array.from({ length: 100 }, (_, i) => {
    const col = i % 10, row = Math.floor(i / 10);
    const x = (col - 4.5) * 1.99 + (col < 5 ? -.52 : .52);
    const z = (row - 4.5) * 2.02 + (row < 5 ? -.33 : .33);
    const zone = (row < 5 ? 0 : 2) + (col < 5 ? 0 : 1);
    for (const [thing, y, rot] of [[borders, .04, 0], [pads, .091, 0], [mark, .142, Math.PI / 2]]) {
      obj.position.set(x, y, z); obj.rotation.set(rot, 0, 0); obj.scale.setScalar(1); obj.updateMatrix(); thing.setMatrixAt(i, obj.matrix);
    }
    return { x, z, zone };
  });
  scene.add(borders, pads, mark);
  const ring = mesh(scene, new T.TorusGeometry(.83, .034, 8, 32), new T.MeshBasicMaterial({ color: 0xffd791 }), 0, .072, 0, 1, 1, 1);
  ring.rotation.x = Math.PI / 2;
  const shadowMat = new T.MeshBasicMaterial({ color: 0x22231b, transparent: true, opacity: .26, depthWrite: false });
  const shadow = mesh(scene, new T.CircleGeometry(.35, 28), shadowMat, 0, .03, 0, 1, .85, 1); shadow.rotation.x = -Math.PI / 2;
  const avatar = studioCharacter(scene, linen, 0xb18765);
  const teacher = studioCharacter(scene, 0xb0a190, 0xb79075);
  teacher.root.position.set(0, .28, -12.1); teacher.root.rotation.y = 0;
  // Seated neighbors share geometry and render in one batch per body part.
  const model = studioCharacter(new T.Group(), linen, 0xa77e60);
  model.root.rotation.y = Math.PI;
  model.pose(0, 0, true, false, 1);
  model.root.updateMatrixWorld(true);
  const crowd = [];
  model.root.traverse((part) => {
    if (!part.isMesh) return;
    const batch = new T.InstancedMesh(part.geometry, material(0xffffff), 100);
    batch.frustumCulled = false;
    batch.count = 0;
    scene.add(batch);
    crowd.push({ batch, transform: part.matrixWorld.clone(), coat: part.material === material(linen), color: part.material.color });
  });
  const pos = avatar.root.position;
  pos.set(0, 0, 13.1); avatar.root.rotation.y = Math.PI;
  const keys = new Set();
  const ray = new T.Raycaster(), cursor = new T.Vector2();
  const move = new T.Vector3(), camTarget = new T.Vector3();
  const direction = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
  let chosen = 0, selected = 0, booked = 0, occupied = new Set(), goal = 0, active = true, controls = false, pendingFrame = 0, previous = 0, speed = 0, time = 0, yaw = 0, ready = false;
  function select(id) {
    if (chosen === id) return;
    chosen = id;
    onSelect(id, Boolean(goal));
  }
  function focusSeat(id) {
    if (!controls || !id || booked) return;
    goal = id;
    selected = id;
    chosen = id;
    onSelect(id, true);
  }
  function reserve() {
    if (!goal && !booked && chosen && !occupied.has(chosen)) onReserve(chosen);
  }
  function press(code, down) {
    if (!controls || !active || booked) return;
    if (down) { keys.add(code); goal = 0; selected = 0; onSelect(chosen, false); }
    else keys.delete(code);
  }
  const typing = (event) => event.target instanceof HTMLElement && (event.target.closest('button, input, select, textarea, a') || event.target.isContentEditable);
  window.addEventListener('keydown', (event) => {
    if (!controls || !active || document.querySelector('dialog[open]') || typing(event) || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.code === 'KeyE' && !event.repeat) reserve();
    if (event.code in direction) { event.preventDefault(); press(event.code, true); }
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());
  let origin;
  canvas.addEventListener('pointerdown', (event) => { if (controls) { origin = { x: event.clientX, y: event.clientY, yaw }; canvas.setPointerCapture(event.pointerId); } });
  canvas.addEventListener('pointermove', (event) => { if (origin) yaw = clamp(origin.yaw - (event.clientX - origin.x) * .004, -.8, .8); });
  canvas.addEventListener('pointercancel', () => { origin = null; });
  canvas.addEventListener('pointerup', (event) => {
    if (!origin) return;
    const drag = Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 7;
    origin = null;
    if (drag || booked) return;
    const rect = canvas.getBoundingClientRect();
    cursor.set(2 * (event.clientX - rect.x) / rect.width - 1, 1 - 2 * (event.clientY - rect.y) / rect.height);
    ray.setFromCamera(cursor, camera);
    const hit = ray.intersectObject(pads)[0];
    if (hit) focusSeat(hit.instanceId + 1);
  });

  function updateSeats(list, mine) {
    if (booked === mine && occupied.size === list.length && list.every((id) => occupied.has(id))) return;
    occupied = new Set(list);
    if (mine && mine !== booked) { pos.set(spots[mine - 1].x, 0, spots[mine - 1].z); avatar.root.rotation.y = Math.PI; goal = 0; keys.clear(); }
    booked = mine || 0;
    let neighbors = 0;
    const placement = new T.Matrix4(), transform = new T.Matrix4();
    const crowdColors = [0x666c61, 0x897362, 0x727d83, 0x666071].map((hex) => new T.Color(hex));
    for (const [i, spot] of spots.entries()) {
      const id = i + 1;
      pads.setColorAt(i, new T.Color(id === mine ? 0xc5a267 : occupied.has(id) ? 0x514f47 : zones[spot.zone]));
      if (occupied.has(id) && id !== mine) {
        placement.makeTranslation(spot.x, 0, spot.z);
        for (const part of crowd) {
          part.batch.setMatrixAt(neighbors, transform.multiplyMatrices(placement, part.transform));
          part.batch.setColorAt(neighbors, part.coat ? crowdColors[id % 4] : part.color);
        }
        neighbors++;
      }
    }
    for (const { batch } of crowd) {
      batch.count = neighbors;
      batch.instanceMatrix.needsUpdate = true;
      if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
    }
    pads.instanceColor.needsUpdate = true;
    if (chosen) onSelect(chosen, Boolean(goal));
  }

  function frame(ms) {
    pendingFrame = 0;
    if (!active) return;
    const dt = Math.min(.045, (ms - (previous || ms)) / 1000); previous = ms;
    time += dt;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w && h && (camera.aspect !== w / h || !ready)) {
      camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h, false);
    }
    move.set(0, 0, 0);
    if (!booked) {
      for (const key of keys) if (direction[key]) { move.x += direction[key][0]; move.z += direction[key][1]; }
      if (goal) {
        const target = spots[goal - 1];
        move.set(target.x - pos.x, 0, target.z + .82 - pos.z);
        if (move.length() < .14) { goal = 0; move.set(0, 0, 0); onSelect(chosen, false); }
      }
      if (move.lengthSq()) {
        move.normalize();
        const turn = Math.atan2(move.x, move.z);
        const angle = Math.atan2(Math.sin(turn - avatar.root.rotation.y), Math.cos(turn - avatar.root.rotation.y));
        avatar.root.rotation.y += angle * (1 - Math.exp(-dt * 13));
        pos.x = clamp(pos.x + move.x * dt * 3.95, -11.6, 11.6);
        pos.z = clamp(pos.z + move.z * dt * 3.95, -10.7, 13.25);
      }
      if (!selected) {
        let near = 0, best = 1.31;
        for (const [i, spot] of spots.entries()) {
          const distance = Math.hypot(spot.x - pos.x, spot.z - pos.z);
          if (distance < best) { near = i + 1; best = distance; }
        }
        select(near);
      }
    }
    ring.visible = Boolean(chosen && !booked);
    if (ring.visible) { ring.position.x = spots[chosen - 1].x; ring.position.z = spots[chosen - 1].z; }
    speed = T.MathUtils.lerp(speed, move.length(), 1 - Math.exp(-dt * 9));
    avatar.pose(time, speed, booked, false, 1 - Math.exp(-dt * 7));
    teacher.pose(time, 0, true, true, 1 - Math.exp(-dt * 5));
    shadow.position.x = pos.x; shadow.position.z = pos.z;
    const mobile = w < 680;
    const viewAngle = clamp(yaw + (booked ? .23 : 0), -.82, .82);
    camTarget.set(pos.x + Math.sin(viewAngle) * 6.1, booked ? 2.75 : mobile ? 4.0 : 3.25, pos.z + (booked ? 4.15 : 5.7) * Math.cos(viewAngle));
    camera.position.lerp(camTarget, ready ? 1 - Math.exp(-dt * 4) : 1);
    camera.lookAt(pos.x + Math.sin(yaw) * 2 - (mobile && !controls ? 1.13 : 0), booked ? .66 : .85, pos.z - (booked ? 1.45 : mobile ? 2.3 : 3.4));
    renderer.render(scene, camera);
    if (!ready) { ready = true; canvas.dataset.ready = 'true'; }
    pendingFrame = requestAnimationFrame(frame);
  }
  updateSeats([], null);
  pendingFrame = requestAnimationFrame(frame);
  return {
    focusSeat, reserve, press, updateSeats,
    enter() { controls = true; },
    active(value) {
      active = value;
      keys.clear();
      previous = 0;
      if (value && !pendingFrame) pendingFrame = requestAnimationFrame(frame);
      if (!value && pendingFrame) { cancelAnimationFrame(pendingFrame); pendingFrame = 0; }
    },
  };
}
