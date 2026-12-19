import * as THREE from 'three';

export type EnemyAiState = 'patrol' | 'chase' | 'down';

export interface EnemyUnit {
  root: THREE.Group;
  pose: THREE.Group;
  torso: THREE.Mesh;
  hp: number;
  maxHp: number;
  state: EnemyAiState;
  waypoints: THREE.Vector3[];
  waypointIndex: number;
  lostTimer: number;
  fireCooldown: number;
  downTimer: number;
  muzzle: THREE.Object3D;
  uniformMat: THREE.MeshStandardMaterial;
}

/** 巡逻兵程序建模：真实人类比例，分件躯干/头/四肢/枪械。 */
export function buildEnemy(waypoints: THREE.Vector3[], hp: number): EnemyUnit {
  const root = new THREE.Group();
  root.userData.debugRole = 'enemy';
  const pose = new THREE.Group();
  root.add(pose);

  const uniformMat = new THREE.MeshStandardMaterial({ color: 0x55604a, roughness: 0.9, metalness: 0.05 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x38403a, roughness: 0.85, metalness: 0.1 });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0x414a38, roughness: 0.8, metalness: 0.15 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0x7d614f, roughness: 0.85 });
  const gearMat = new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.5, metalness: 0.7 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.55, 0.26), uniformMat);
  torso.position.y = 1.25;
  torso.castShadow = true;
  pose.add(torso);

  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.34, 0.3), vestMat);
  vest.position.y = 1.28;
  pose.add(vest);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.22), skinMat);
  head.position.y = 1.66;
  pose.add(head);

  const helmet = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.14, 10), helmetMat);
  helmet.position.y = 1.8;
  pose.add(helmet);

  const legGeo = new THREE.BoxGeometry(0.16, 0.75, 0.18);
  const legL = new THREE.Mesh(legGeo, uniformMat);
  legL.position.set(-0.13, 0.4, 0);
  pose.add(legL);
  const legR = new THREE.Mesh(legGeo, uniformMat);
  legR.position.set(0.13, 0.4, 0);
  pose.add(legR);

  const armGeo = new THREE.BoxGeometry(0.12, 0.5, 0.14);
  const armL = new THREE.Mesh(armGeo, uniformMat);
  armL.position.set(-0.3, 1.3, 0.05);
  armL.rotation.x = -0.6;
  pose.add(armL);
  const armR = new THREE.Mesh(armGeo, uniformMat);
  armR.position.set(0.3, 1.3, 0.05);
  armR.rotation.x = -0.6;
  pose.add(armR);

  const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.6), gearMat);
  rifle.position.set(0.18, 1.25, 0.3);
  pose.add(rifle);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0.18, 1.25, 0.62);
  pose.add(muzzle);

  return {
    root,
    pose,
    torso,
    hp,
    maxHp: hp,
    state: 'patrol',
    waypoints,
    waypointIndex: 0,
    lostTimer: 0,
    fireCooldown: 0,
    downTimer: 0,
    muzzle,
    uniformMat,
  };
}
