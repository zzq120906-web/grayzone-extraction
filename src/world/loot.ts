import * as THREE from 'three';
import type { LootDef } from '../data/tables';

export interface LootNode {
  group: THREE.Group;
  def: LootDef;
  position: THREE.Vector3;
  taken: boolean;
}

/** 地面拾取物程序建模：按类别区分轮廓与配色。 */
export function buildLootNode(def: LootDef): THREE.Group {
  const group = new THREE.Group();
  group.userData.debugRole = 'loot-pickup';

  const baseMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(def.color),
    roughness: 0.55,
    metalness: def.kind === 'valuable' ? 0.6 : 0.2,
    emissive: new THREE.Color(def.color),
    emissiveIntensity: 0.12,
  });

  if (def.kind === 'ammo') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.2), baseMat);
    box.position.y = 0.09;
    group.add(box);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.08), new THREE.MeshStandardMaterial({ color: 0x20241f, roughness: 0.8 }));
    band.position.y = 0.12;
    group.add(band);
  } else if (def.kind === 'med') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.22), baseMat);
    box.position.y = 0.08;
    group.add(box);
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.05), new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.7 }));
    cross.position.y = 0.17;
    group.add(cross);
  } else if (def.kind === 'weapon') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.5), baseMat);
    body.position.y = 0.08;
    group.add(body);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.07), new THREE.MeshStandardMaterial({ color: 0x2b312c, roughness: 0.9 }));
    grip.position.set(0, 0.02, 0.14);
    group.add(grip);
  } else {
    const item = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.16), baseMat);
    item.position.y = 0.08;
    group.add(item);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.1), new THREE.MeshStandardMaterial({ color: 0x2c3134, roughness: 0.5, metalness: 0.5 }));
    cap.position.y = 0.16;
    group.add(cap);
  }

  // 拾取标记环。
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0x8fc6d4,
    emissive: 0x4f7f8c,
    emissiveIntensity: 0.5,
    roughness: 0.6,
    transparent: true,
    opacity: 0.6,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.3, 18), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  group.add(ring);

  return group;
}
