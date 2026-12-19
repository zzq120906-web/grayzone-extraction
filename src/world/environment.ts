import * as THREE from 'three';

export interface Obstacle {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface EnvironmentBuild {
  obstacles: Obstacle[];
  extractGroup: THREE.Group;
  extractCenter: THREE.Vector3;
  spawn: THREE.Vector3;
}

/** 确定性伪随机，保证布局稳定。 */
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function box(
  material: THREE.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildEnvironment(scene: THREE.Scene): EnvironmentBuild {
  const rand = mulberry32(20261219);
  const obstacles: Obstacle[] = [];
  const half = 40;

  const concrete = new THREE.MeshStandardMaterial({ color: 0x767c7e, roughness: 0.9, metalness: 0.05 });
  const concreteDark = new THREE.MeshStandardMaterial({ color: 0x565c5f, roughness: 0.93, metalness: 0.04 });
  const rust = new THREE.MeshStandardMaterial({ color: 0x6b4a3a, roughness: 0.82, metalness: 0.35 });
  const rustDark = new THREE.MeshStandardMaterial({ color: 0x46362c, roughness: 0.88, metalness: 0.3 });
  const olive = new THREE.MeshStandardMaterial({ color: 0x59614c, roughness: 0.86, metalness: 0.05 });
  const tan = new THREE.MeshStandardMaterial({ color: 0x6b5f45, roughness: 0.88, metalness: 0.04 });
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x495054, roughness: 0.95, metalness: 0.03, vertexColors: true });

  // 地面：顶点色噪声打破均匀。
  const groundGeo = new THREE.PlaneGeometry(half * 2, half * 2, 24, 24);
  groundGeo.rotateX(-Math.PI / 2);
  const pos = groundGeo.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const v = 0.30 + rand() * 0.13;
    colors[i * 3] = v;
    colors[i * 3 + 1] = v + 0.015;
    colors[i * 3 + 2] = v + 0.025;
  }
  groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  ground.name = 'ground';
  scene.add(ground);

  // 外围围墙。
  const wallH = 2.5;
  const wallT = 0.5;
  const wallDefs: Array<[number, number, number, number, number]> = [
    [0, -half, half * 2, wallT, wallH],
    [0, half, half * 2, wallT, wallH],
    [-half, 0, wallT, half * 2, wallH],
    [half, 0, wallT, half * 2, wallH],
  ];
  for (const [x, z, w, d, h] of wallDefs) {
    scene.add(box(concreteDark, w, h, d, x, h / 2, z));
    obstacles.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  }

  // 混凝土厂房两栋。
  const buildings: Array<[number, number, number, number, number, THREE.Material]> = [
    [-14, -10, 14, 6, 10, concrete],
    [15, 8, 12, 5, 9, concreteDark],
  ];
  for (const [x, z, w, h, d, mat] of buildings) {
    scene.add(box(mat, w, h, d, x, h / 2, z));
    // 屋顶与破碎窗洞贴片。
    scene.add(box(concreteDark, w + 0.4, 0.3, d + 0.4, x, h + 0.15, z));
    const windowMat = new THREE.MeshStandardMaterial({ color: 0x161c20, roughness: 0.6, metalness: 0.2 });
    for (let i = -1; i <= 1; i += 1) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.2), windowMat);
      win.position.set(x + i * 3.5, 2.6, z + d / 2 + 0.02);
      scene.add(win);
    }
    obstacles.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  }

  // 锈蚀集装箱排。
  const containerSpots: Array<[number, number, number]> = [
    [-24, 2, 0.1],
    [-24, 11, -0.08],
    [-24, 20, 0.05],
    [24, -2, -0.1],
    [24, 7, 0.06],
    [24, 16, -0.05],
    [8, -18, 0.12],
    [-8, -22, -0.1],
  ];
  for (const [x, z, rot] of containerSpots) {
    const container = new THREE.Group();
    const body = box(rust, 6, 2.6, 2.6, 0, 1.3, 0);
    container.add(body);
    // 波纹棱条。
    for (let i = -2; i <= 2; i += 1) {
      const rib = box(rustDark, 0.12, 2.4, 2.62, i * 1.1, 1.3, 0);
      container.add(rib);
    }
    container.position.set(x, 0, z);
    container.rotation.y = rot;
    scene.add(container);
    const halfW = 3 * Math.abs(Math.cos(rot)) + 1.3 * Math.abs(Math.sin(rot));
    const halfD = 3 * Math.abs(Math.sin(rot)) + 1.3 * Math.abs(Math.cos(rot));
    obstacles.push({ minX: x - halfW, maxX: x + halfW, minZ: z - halfD, maxZ: z + halfD });
  }

  // 战术物资箱。
  const crateSpots: Array<[number, number]> = [
    [-6, 18], [6, 20], [-18, 24], [18, -14], [-2, -6], [10, -20],
    [-16, 0], [20, 22], [4, 10], [-10, -16],
  ];
  for (let i = 0; i < crateSpots.length; i += 1) {
    const [x, z] = crateSpots[i]!;
    const crate = box(i % 2 === 0 ? olive : tan, 0.6, 0.45, 0.45, x, 0.225, z);
    scene.add(crate);
    obstacles.push({ minX: x - 0.3, maxX: x + 0.3, minZ: z - 0.23, maxZ: z + 0.23 });
  }

  // 泥水坑：扁平反光圆盘。
  const puddleMat = new THREE.MeshStandardMaterial({
    color: 0x354852,
    roughness: 0.08,
    metalness: 0.15,
    transparent: true,
    opacity: 0.88,
  });
  for (let i = 0; i < 6; i += 1) {
    const px = -28 + rand() * 56;
    const pz = -28 + rand() * 56;
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(0.9 + rand() * 1.2, 20), puddleMat);
    puddle.rotation.x = -Math.PI / 2;
    puddle.position.set(px, 0.015, pz);
    puddle.receiveShadow = true;
    scene.add(puddle);
  }

  // 废墟碎块（实例化小方块）。
  const rubbleGeo = new THREE.BoxGeometry(0.3, 0.2, 0.3);
  const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x555b5e, roughness: 0.95 });
  const rubble = new THREE.InstancedMesh(rubbleGeo, rubbleMat, 40);
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  for (let i = 0; i < 40; i += 1) {
    euler.set(rand() * 0.6, rand() * Math.PI, rand() * 0.6);
    quat.setFromEuler(euler);
    matrix.compose(
      new THREE.Vector3(-36 + rand() * 72, 0.1, -36 + rand() * 72),
      quat,
      new THREE.Vector3(0.6 + rand(), 0.5 + rand() * 0.8, 0.6 + rand()),
    );
    rubble.setMatrixAt(i, matrix);
  }
  rubble.instanceMatrix.needsUpdate = true;
  rubble.castShadow = true;
  scene.add(rubble);

  // 撤离区：地面环 + 冷青色光柱。
  const extractGroup = new THREE.Group();
  extractGroup.name = 'extraction-zone';
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0x7d9aa5,
    emissive: 0x4f7f8c,
    emissiveIntensity: 0.8,
    roughness: 0.5,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(3.2, 4, 32), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  extractGroup.add(ring);

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x8fc6d4,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 12, 24, 1, true), beamMat);
  beam.position.y = 6;
  extractGroup.add(beam);

  const extractCenter = new THREE.Vector3(0, 0, -30);
  extractGroup.position.copy(extractCenter);
  scene.add(extractGroup);

  const spawn = new THREE.Vector3(0, 1.7, 30);
  return { obstacles, extractGroup, extractCenter, spawn };
}
