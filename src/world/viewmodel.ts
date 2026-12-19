import * as THREE from 'three';
import { weaponById } from '../data/tables';

export interface Viewmodel {
  root: THREE.Group;
  pose: THREE.Group;
  muzzle: THREE.Object3D;
}

/** 第一人称手持武器 + 手部程序建模。 */
export function buildViewmodel(weaponId: string): Viewmodel {
  const def = weaponById(weaponId);
  const root = new THREE.Group();
  const pose = new THREE.Group();
  root.add(pose);

  const metal = new THREE.MeshStandardMaterial({
    color: new THREE.Color(def.metal),
    roughness: 0.38,
    metalness: 0.82,
  });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.5, metalness: 0.7 });
  const nylon = new THREE.MeshStandardMaterial({ color: 0x2b312c, roughness: 0.9, metalness: 0.05 });
  const skin = new THREE.MeshStandardMaterial({ color: 0x8a6a55, roughness: 0.8, metalness: 0.0 });

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.3), metal);
  receiver.position.set(0, 0, 0);
  pose.add(receiver);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, def.barrel, 10), darkMetal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.02, -0.15 - def.barrel / 2);
  pose.add(barrel);

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.13, 0.07), nylon);
  grip.position.set(0, -0.1, 0.1);
  grip.rotation.x = 0.35;
  pose.add(grip);

  const magazine = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.09), nylon);
  magazine.position.set(0, -0.11, -0.02);
  pose.add(magazine);

  if (weaponId === 'mp9') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.09, 0.18), nylon);
    stock.position.set(0, 0.0, 0.24);
    pose.add(stock);
    const fore = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.12), nylon);
    fore.position.set(0, -0.04, -0.18);
    pose.add(fore);
  }
  if (weaponId === 'ak74') {
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.1), nylon);
    mag.position.set(0, -0.13, -0.04);
    mag.rotation.x = -0.25;
    pose.add(mag);
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 0.8, metalness: 0.05 });
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.22), wood);
    handguard.position.set(0, -0.02, -0.16);
    pose.add(handguard);
  }

  // 准星。
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03, 0.012), darkMetal);
  sight.position.set(0, 0.07, -0.1);
  pose.add(sight);

  // 双手。
  const handR = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.09), skin);
  handR.position.set(0.01, -0.09, 0.08);
  pose.add(handR);
  const handL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.1), skin);
  handL.position.set(0.0, -0.07, -0.16);
  pose.add(handL);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.02, -0.15 - def.barrel);
  pose.add(muzzle);

  root.position.set(0.26, -0.22, -0.5);
  return { root, pose, muzzle };
}
