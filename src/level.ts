import {
  disposeObject3D,
  restoreRendererState,
  saveRendererState,
  sound,
  type Level,
  type LevelContext,
} from '@seastar/liko3d';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildEnvironment, type EnvironmentBuild } from './world/environment';
import { buildViewmodel, type Viewmodel } from './world/viewmodel';
import { buildEnemy, type EnemyUnit } from './world/enemy';
import { buildLootNode, type LootNode } from './world/loot';
import { createParticlePool, type ParticlePool } from './world/particles';
import {
  weaponById,
  medById,
  containerById,
  difficultyById,
  LOOT_TABLE,
} from './data/tables';
import type { GameData, LootEntry } from './config';
import { createFloatingStick, type FloatingStick } from './input/floating-stick';
import type { HudUi } from './ui/hud';

const PLAYER_RADIUS = 0.35;
const WORLD_HALF = 39.5;
const ENEMY_SHOOT_RANGE = 16;
const PICKUP_RANGE = 1.9;

interface Casing {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  active: boolean;
}

export function createLevel({ app }: LevelContext<GameData>): Level {
  const rendererState = saveRendererState(app.renderer);
  const scene = new THREE.Scene();
  scene.name = 'grayzone-raid';
  const camera = new THREE.PerspectiveCamera(72, app.viewWidth / app.viewHeight, 0.05, 200);
  camera.name = 'main-camera';
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 1.7, 30);
  scene.add(camera);

  let destroyed = false;

  // 阴天冷色调：雾、背景与双光源基线。
  scene.background = new THREE.Color(0x3a454c);
  scene.fog = new THREE.Fog(0x414d55, 14, 60);
  const hemi = new THREE.HemisphereLight(0xb8c9d2, 0x3a3d38, 1.1);
  scene.add(hemi);
  const keyLight = new THREE.DirectionalLight(0xd6e0e2, 1.4);
  keyLight.position.set(18, 26, 10);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -42;
  keyLight.shadow.camera.right = 42;
  keyLight.shadow.camera.top = 42;
  keyLight.shadow.camera.bottom = -42;
  keyLight.shadow.camera.far = 80;
  scene.add(keyLight);
  app.renderer.shadowMap.enabled = true;
  app.renderer.shadowMap.type = THREE.PCFShadowMap;
  app.renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const pmrem = new THREE.PMREMGenerator(app.renderer);
  const roomEnv = new RoomEnvironment();
  const envTarget = pmrem.fromScene(roomEnv, 0.04);
  roomEnv.dispose();
  pmrem.dispose();
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.7;

  const env: EnvironmentBuild = buildEnvironment(scene);

  // 粒子图集（fx-particles）。
  const fxTexture = new THREE.TextureLoader().load(app.assets.resolve('assets://fx-particles'));
  fxTexture.colorSpace = THREE.SRGBColorSpace;
  const particles: ParticlePool = createParticlePool(scene, fxTexture);

  // 弹壳池（固定 30 枚，TTL 回收）。
  const casingGeo = new THREE.BoxGeometry(0.02, 0.02, 0.06);
  const casingMat = new THREE.MeshStandardMaterial({ color: 0xb08a3a, roughness: 0.35, metalness: 0.8 });
  const casings: Casing[] = [];
  for (let i = 0; i < 30; i += 1) {
    const mesh = new THREE.Mesh(casingGeo, casingMat);
    mesh.visible = false;
    scene.add(mesh);
    casings.push({ mesh, vel: new THREE.Vector3(), life: 0, active: false });
  }

  const stick: FloatingStick = createFloatingStick(app.canvas, { startsIn: u => u < 0.5 });
  const inputSignal = new AbortController();
  const lookPointers = new Map<number, { x: number; y: number }>();

  let raiding = false;
  let bagOpen = false;
  let firing = false;
  let yaw = 0;
  let pitch = 0;
  let fireCooldown = 0;
  let reloadTimer = 0;
  let extractProgress = 0;
  let cameraKick = 0;
  let viewKick = 0;
  let damageFlash = 0;
  let elapsedRaid = 0;

  let viewmodel: Viewmodel | null = null;
  let enemies: EnemyUnit[] = [];
  let enemyMeshes: THREE.Mesh[] = [];
  let lootNodes: LootNode[] = [];
  const enemyHomes = new Map<EnemyUnit, THREE.Vector3>();
  let hud: HudUi | null = null;
  const flashTimers = new Map<EnemyUnit, number>();

  const get = <K extends keyof GameData & string>(key: K): GameData[K] => app.data.get(key);
  const set = <K extends keyof GameData & string>(key: K, value: GameData[K]): void => app.data.set(key, value);

  function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }

  // ---------- 碰撞 ----------

  function collideMove(pos: THREE.Vector3, dx: number, dz: number): void {
    let nx = pos.x + dx;
    for (const obstacle of env.obstacles) {
      if (
        nx > obstacle.minX - PLAYER_RADIUS &&
        nx < obstacle.maxX + PLAYER_RADIUS &&
        pos.z > obstacle.minZ - PLAYER_RADIUS &&
        pos.z < obstacle.maxZ + PLAYER_RADIUS
      ) {
        nx = pos.x;
        break;
      }
    }
    let nz = pos.z + dz;
    for (const obstacle of env.obstacles) {
      if (
        nx > obstacle.minX - PLAYER_RADIUS &&
        nx < obstacle.maxX + PLAYER_RADIUS &&
        nz > obstacle.minZ - PLAYER_RADIUS &&
        nz < obstacle.maxZ + PLAYER_RADIUS
      ) {
        nz = pos.z;
        break;
      }
    }
    pos.x = clamp(nx, -WORLD_HALF, WORLD_HALF);
    pos.z = clamp(nz, -WORLD_HALF, WORLD_HALF);
  }

  // ---------- 生成 ----------

  function spawnEnemies(): void {
    const diff = difficultyById(get('difficulty'));
    const spots: Array<[number, number]> = [
      [-16, -8],
      [14, -14],
      [0, -20],
      [22, 4],
      [-24, 12],
    ];
    for (let i = 0; i < diff.enemyCount; i += 1) {
      const spot = spots[i % spots.length]!;
      const wpA = new THREE.Vector3(spot[0] + 4, 0, spot[1] + 3);
      const wpB = new THREE.Vector3(spot[0] - 4, 0, spot[1] - 3);
      const enemy = buildEnemy([wpA, wpB], diff.enemyHp);
      enemy.root.position.set(spot[0], 0, spot[1]);
      enemyHomes.set(enemy, new THREE.Vector3(spot[0], 0, spot[1]));
      enemy.root.traverse(child => {
        if (child instanceof THREE.Mesh) {
          child.userData.enemyRef = enemy;
          enemyMeshes.push(child);
        }
      });
      scene.add(enemy.root);
      enemies.push(enemy);
    }
  }

  function spawnLoot(): void {
    const diff = difficultyById(get('difficulty'));
    const count = 9 + diff.enemyCount;
    for (let i = 0; i < count; i += 1) {
      const def = LOOT_TABLE[i % LOOT_TABLE.length]!;
      const x = -30 + Math.random() * 60;
      const z = -26 + Math.random() * 52;
      const group = buildLootNode(def);
      group.position.set(x, 0, z);
      scene.add(group);
      lootNodes.push({
        group,
        def,
        position: group.position.clone(),
        taken: false,
      });
    }
  }

  function teardownRaid(): void {
    for (const enemy of enemies) disposeObject3D(enemy.root);
    for (const node of lootNodes) disposeObject3D(node.group);
    if (viewmodel) disposeObject3D(viewmodel.root);
    enemies = [];
    enemyMeshes = [];
    enemyHomes.clear();
    lootNodes = [];
    viewmodel = null;
    flashTimers.clear();
    particles.clear();
    for (const casing of casings) {
      casing.active = false;
      casing.mesh.visible = false;
    }
  }

  // ---------- 流程 ----------

  function startRaid(): void {
    const weapon = weaponById(get('weaponId'));
    const med = medById(get('medId'));

    set('hp', 100);
    set('armor', 50);
    set('ammo', weapon.magSize);
    set('reserve', weapon.reserve);
    set('medCount', med.count);
    set('kills', 0);
    set('lootValue', 0);
    set('lootCount', 0);
    set('lootList', []);
    set('extractProgress', 0);
    set('raidTime', 0);
    set('bagOpen', false);

    viewmodel = buildViewmodel(get('weaponId'));
    camera.add(viewmodel.root);
    spawnEnemies();
    spawnLoot();

    raiding = true;
    bagOpen = false;
    firing = false;
    reloadTimer = 0;
    fireCooldown = 0;
    extractProgress = 0;
    elapsedRaid = 0;
    camera.position.copy(env.spawn);
    yaw = 0;
    pitch = 0;
    stick.setEnabled(true);

    set('phase', 'raid');
    app.ui.hide('briefing');
    hud = app.ui.show('hud') as HudUi;
    sound.play(app.assets.resolve('assets://ui-click'), 0.6);
  }

  function backToBriefing(): void {
    teardownRaid();
    const weapon = weaponById(get('weaponId'));
    const med = medById(get('medId'));
    set('hp', 100);
    set('armor', 50);
    set('ammo', weapon.magSize);
    set('reserve', weapon.reserve);
    set('medCount', med.count);
    set('kills', 0);
    set('lootValue', 0);
    set('lootCount', 0);
    set('lootList', []);
    set('extractProgress', 0);
    set('raidTime', 0);
    set('bagOpen', false);
    raiding = false;
    bagOpen = false;
    stick.setEnabled(false);
    set('phase', 'briefing');
    app.ui.hide('settlement');
    app.ui.hide('hud');
    hud = null;
    app.ui.show('briefing');
    sound.play(app.assets.resolve('assets://ui-click'), 0.6);
  }

  function onExtracted(): void {
    raiding = false;
    stick.setEnabled(false);
    set('phase', 'extracted');
    app.ui.hide('hud');
    app.ui.show('settlement');
    sound.play(app.assets.resolve('assets://extract-success'), 0.9);
    // 撤离光柱上升粒子。
    for (let i = 0; i < 24; i += 1) {
      particles.spawn({
        position: new THREE.Vector3(
          env.extractCenter.x + (Math.random() - 0.5) * 5,
          0.3,
          env.extractCenter.z + (Math.random() - 0.5) * 5,
        ),
        velocity: new THREE.Vector3(0, 1.4 + Math.random(), 0),
        color: new THREE.Color(0x8fc6d4),
        life: 1.4,
        size: 0.16,
        col: 3,
        row: 2,
      });
    }
  }

  function onKilled(): void {
    raiding = false;
    stick.setEnabled(false);
    set('lootList', []);
    set('lootCount', 0);
    set('lootValue', 0);
    set('phase', 'killed');
    app.ui.hide('hud');
    app.ui.show('settlement');
    sound.play(app.assets.resolve('assets://raid-fail'), 0.9);
  }

  // ---------- 战斗 ----------

  function spawnMuzzleFlash(): void {
    if (!viewmodel) return;
    const pos = new THREE.Vector3();
    viewmodel.muzzle.getWorldPosition(pos);
    particles.spawn({
      position: pos,
      velocity: new THREE.Vector3(),
      color: new THREE.Color(0xffc873),
      life: 0.08,
      size: 0.22,
      col: 0,
      row: 0,
    });
  }

  function spawnCasing(): void {
    if (!viewmodel) return;
    const casing = casings.find(item => !item.active);
    if (!casing) return;
    const pos = new THREE.Vector3();
    viewmodel.muzzle.getWorldPosition(pos);
    casing.mesh.position.copy(pos);
    const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    casing.vel.set(
      side.x * (0.7 + Math.random() * 0.7),
      0.8 + Math.random() * 0.5,
      side.z * (0.7 + Math.random() * 0.7),
    );
    casing.life = 1.2;
    casing.active = true;
    casing.mesh.visible = true;
  }

  function raycastEnemy(): EnemyUnit | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    ray.far = 60;
    const alive = enemyMeshes.filter(m => m.visible);
    const hits = ray.intersectObjects(alive, false);
    if (hits.length === 0) return null;
    const first = hits[0]!;
    const ref = first.object.userData as { enemyRef?: EnemyUnit };
    return ref.enemyRef ?? null;
  }

  function damageEnemy(enemy: EnemyUnit, damage: number, point: THREE.Vector3): void {
    if (enemy.state === 'down') return;
    enemy.hp -= damage;
    flashTimers.set(enemy, 0.12);
    particles.spawn({
      position: point,
      velocity: new THREE.Vector3((Math.random() - 0.5) * 1.5, 0.6, (Math.random() - 0.5) * 1.5),
      color: new THREE.Color(0xffa050),
      life: 0.35,
      size: 0.14,
      col: 1,
      row: 0,
      gravity: 4,
    });
    if (enemy.hp <= 0) {
      enemy.state = 'down';
      enemy.downTimer = 0;
      set('kills', get('kills') + 1);
      sound.play(app.assets.resolve('assets://enemy-down'), 0.8);
      particles.spawn({
        position: new THREE.Vector3(enemy.root.position.x, 1, enemy.root.position.z),
        velocity: new THREE.Vector3(0, 0.8, 0),
        color: new THREE.Color(0x5a6266),
        life: 0.8,
        size: 0.3,
        col: 2,
        row: 1,
      });
    } else {
      sound.play(app.assets.resolve('assets://hit-mark'), 0.7);
    }
  }

  function tryFire(dt: number): void {
    if (!raiding || bagOpen || reloadTimer > 0) return;
    fireCooldown -= dt;
    if (!firing || fireCooldown > 0) return;
    const weapon = weaponById(get('weaponId'));
    if (get('ammo') <= 0) return;
    fireCooldown = weapon.interval;
    set('ammo', get('ammo') - 1);
    set('reserve', get('reserve'));

    if (weapon.sfx === 'shoot-pistol') {
      sound.play(app.assets.resolve('assets://shoot-pistol'), 0.8);
    } else {
      sound.play(app.assets.resolve('assets://shoot-rifle'), 0.7);
    }
    spawnMuzzleFlash();
    spawnCasing();
    cameraKick = 1;
    viewKick = 1;

    const enemy = raycastEnemy();
    if (enemy) {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(0, 0), camera);
      const hits = ray.intersectObjects(enemyMeshes.filter(m => m.visible), false);
      const point = hits.length > 0 ? hits[0]!.point : camera.position.clone();
      damageEnemy(enemy, weapon.damage, point);
    } else {
      // 墙面/地面火花：沿准星方向 18m 落点。
      const forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      const point = camera.position.clone().addScaledVector(forward, 18);
      particles.spawn({
        position: point,
        velocity: new THREE.Vector3((Math.random() - 0.5), 0.5, (Math.random() - 0.5)),
        color: new THREE.Color(0x9a8f7a),
        life: 0.3,
        size: 0.1,
        col: 1,
        row: 0,
        gravity: 5,
      });
    }
  }

  function startReload(): void {
    if (!raiding || bagOpen) return;
    const weapon = weaponById(get('weaponId'));
    if (reloadTimer > 0 || get('ammo') >= weapon.magSize || get('reserve') <= 0) return;
    reloadTimer = weapon.reload;
    sound.play(app.assets.resolve('assets://reload-weapon'), 0.7);
  }

  function updateReload(dt: number): void {
    if (reloadTimer <= 0) return;
    reloadTimer -= dt;
    if (reloadTimer <= 0) {
      const weapon = weaponById(get('weaponId'));
      const need = weapon.magSize - get('ammo');
      const take = Math.min(need, get('reserve'));
      set('ammo', get('ammo') + take);
      set('reserve', get('reserve') - take);
    }
  }

  function enemyShoot(enemy: EnemyUnit, dist: number): void {
    const diff = difficultyById(get('difficulty'));
    const muzzle = new THREE.Vector3();
    enemy.muzzle.getWorldPosition(muzzle);
    particles.spawn({
      position: muzzle,
      velocity: new THREE.Vector3(),
      color: new THREE.Color(0xffc873),
      life: 0.08,
      size: 0.16,
      col: 0,
      row: 0,
    });
    // 距离越近命中率越高。
    const hitChance = clamp(1 - dist / ENEMY_SHOOT_RANGE, 0.25, 0.8);
    if (Math.random() > hitChance) return;
    let dmg = diff.enemyDamage;
    let armor = get('armor');
    if (armor > 0) {
      const absorbed = Math.min(armor, dmg * 0.5);
      armor -= absorbed;
      dmg -= absorbed;
      set('armor', armor);
    }
    set('hp', Math.max(0, get('hp') - dmg));
    damageFlash = 1;
    extractProgress = 0;
    set('extractProgress', 0);
    if (get('hp') <= 0) onKilled();
  }

  function moveEnemy(enemy: EnemyUnit, dir: THREE.Vector3, speed: number, dt: number): void {
    const step = dir.clone().multiplyScalar(speed * dt);
    collideMove(enemy.root.position, step.x, step.z);
  }

  function faceEnemy(enemy: EnemyUnit, target: THREE.Vector3): void {
    const dx = target.x - enemy.root.position.x;
    const dz = target.z - enemy.root.position.z;
    enemy.root.rotation.y = Math.atan2(-dx, -dz);
  }

  function updateEnemies(dt: number): void {
    const radius = get('alertRadius');
    const playerPos = camera.position;
    for (const enemy of enemies) {
      if (enemy.state === 'down') {
        enemy.downTimer += dt;
        enemy.pose.rotation.x = -Math.PI / 2;
        continue;
      }
      const flash = flashTimers.get(enemy) ?? 0;
      if (flash > 0) {
        flashTimers.set(enemy, flash - dt);
        enemy.uniformMat.emissive.setHex(0x882222);
        enemy.uniformMat.emissiveIntensity = 0.6;
      } else {
        enemy.uniformMat.emissiveIntensity = 0;
      }

      const toPlayer = playerPos.clone().sub(enemy.root.position);
      toPlayer.y = 0;
      const dist = toPlayer.length();

      // 撤离区为安全区：敌人不再追击、开火；追击也有离开哨位的牵引距离。
      const inZone = playerPos.distanceTo(env.extractCenter) < 4;
      const home = enemyHomes.get(enemy);
      const leash = home ? enemy.root.position.distanceTo(home) : 0;

      if (inZone) {
        enemy.state = 'patrol';
        enemy.lostTimer = 0;
      } else if (dist < radius) {
        enemy.state = 'chase';
        enemy.lostTimer = 0;
      } else if (enemy.state === 'chase') {
        enemy.lostTimer += dt;
        if (enemy.lostTimer > 6) enemy.state = 'patrol';
      }
      if (enemy.state === 'chase' && home && leash > 18) {
        enemy.state = 'patrol';
      }

      if (enemy.state === 'chase' && !inZone) {
        const speed = dist > 12 ? 3.4 : dist < 8 ? 0 : 2.0;
        if (speed > 0) moveEnemy(enemy, toPlayer.normalize(), speed, dt);
        faceEnemy(enemy, playerPos);
        enemy.fireCooldown -= dt;
        if (dist < ENEMY_SHOOT_RANGE && enemy.fireCooldown <= 0) {
          enemy.fireCooldown = 1.25;
          enemyShoot(enemy, dist);
        }
      } else {
        const wp = enemy.waypoints[enemy.waypointIndex]!;
        const dir = wp.clone().sub(enemy.root.position);
        dir.y = 0;
        if (dir.length() < 0.6) {
          enemy.waypointIndex = (enemy.waypointIndex + 1) % enemy.waypoints.length;
        } else {
          moveEnemy(enemy, dir.normalize(), 1.6, dt);
          faceEnemy(enemy, wp);
        }
      }
    }
  }

  // ---------- 拾取 / 药品 / 背包 ----------

  function nearestLoot(): LootNode | null {
    let best: LootNode | null = null;
    let bestDist = PICKUP_RANGE;
    for (const node of lootNodes) {
      if (node.taken) continue;
      const dist = node.position.distanceTo(camera.position);
      if (dist < bestDist) {
        bestDist = dist;
        best = node;
      }
    }
    return best;
  }

  function interact(): void {
    if (!raiding || bagOpen) return;
    const node = nearestLoot();
    if (!node) return;
    const slots = containerById(get('containerId')).slots;
    if (get('lootCount') >= slots) return;
    const mult = difficultyById(get('difficulty')).lootMultiplier;
    const value = Math.round(node.def.value * mult);
    const entry: LootEntry = { id: node.def.id, name: node.def.name, value, kind: node.def.kind };
    const list = [...get('lootList'), entry];
    set('lootList', list);
    set('lootCount', list.length);
    set('lootValue', get('lootValue') + value);
    if (node.def.kind === 'ammo') set('reserve', get('reserve') + 12);
    if (node.def.kind === 'med') set('medCount', get('medCount') + 1);
    node.taken = true;
    scene.remove(node.group);
    disposeObject3D(node.group);
    sound.play(app.assets.resolve('assets://pickup-loot'), 0.7);
    particles.spawn({
      position: node.position.clone().setY(0.4),
      velocity: new THREE.Vector3(0, 0.8, 0),
      color: new THREE.Color(0x8fc6d4),
      life: 0.5,
      size: 0.14,
      col: 2,
      row: 0,
    });
  }

  function useMed(): void {
    if (!raiding || bagOpen) return;
    if (get('medCount') <= 0 || get('hp') >= 100) return;
    const med = medById(get('medId'));
    set('medCount', get('medCount') - 1);
    set('hp', Math.min(100, get('hp') + med.heal));
    sound.play(app.assets.resolve('assets://use-med'), 0.8);
    for (let i = 0; i < 8; i += 1) {
      particles.spawn({
        position: camera.position.clone().add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), 0)),
        velocity: new THREE.Vector3(0, 0.5, 0),
        color: new THREE.Color(0x7fc68a),
        life: 0.7,
        size: 0.12,
        col: 3,
        row: 2,
      });
    }
  }

  function toggleBag(): void {
    if (!raiding) return;
    bagOpen = !bagOpen;
    set('bagOpen', bagOpen);
    firing = false;
    stick.setEnabled(!bagOpen);
  }

  // ---------- 撤离 ----------

  function updateExtract(dt: number): void {
    const dist = camera.position.distanceTo(env.extractCenter);
    if (dist < 4) {
      extractProgress += dt / get('extractChannel');
      set('extractProgress', Math.min(1, extractProgress));
      if (extractProgress >= 1) onExtracted();
    } else if (extractProgress > 0) {
      extractProgress = 0;
      set('extractProgress', 0);
    }
  }

  // ---------- 移动 ----------

  function updateMovement(dt: number): void {
    let fwd = 0;
    let strafe = 0;
    if (app.keyboard.isKeyDown('KeyW') || app.keyboard.isKeyDown('ArrowUp')) fwd += 1;
    if (app.keyboard.isKeyDown('KeyS') || app.keyboard.isKeyDown('ArrowDown')) fwd -= 1;
    if (app.keyboard.isKeyDown('KeyD') || app.keyboard.isKeyDown('ArrowRight')) strafe += 1;
    if (app.keyboard.isKeyDown('KeyA') || app.keyboard.isKeyDown('ArrowLeft')) strafe -= 1;
    fwd += stick.y;
    strafe += stick.x;

    const speed = get('moveSpeed');
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const mx = (fx * fwd + rx * strafe) * speed * dt;
    const mz = (fz * fwd + rz * strafe) * speed * dt;
    collideMove(camera.position, mx, mz);
  }

  // ---------- 输入监听 ----------

  app.canvas.addEventListener(
    'pointerdown',
    event => {
      if (!raiding) return;
      if (event.pointerType === 'touch') {
        const rect = app.canvas.getBoundingClientRect();
        const u = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0;
        if (u > 0.5) {
          lookPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        }
      } else if (event.button === 0) {
        // 未锁定时本次点击仅用于进入指针锁定，不立即开火；锁定后左键才射击。
        if (document.pointerLockElement === app.canvas) firing = true;
      }
    },
    { signal: inputSignal.signal },
  );

  app.canvas.addEventListener(
    'pointermove',
    event => {
      const pointer = lookPointers.get(event.pointerId);
      if (!pointer) return;
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      yaw -= dx * 0.005;
      pitch = clamp(pitch - dy * 0.005, -1.45, 1.45);
    },
    { signal: inputSignal.signal },
  );

  function releasePointer(event: PointerEvent): void {
    lookPointers.delete(event.pointerId);
    if (event.pointerType !== 'touch') firing = false;
  }
  app.canvas.addEventListener('pointerup', releasePointer, { signal: inputSignal.signal });
  app.canvas.addEventListener('pointercancel', releasePointer, { signal: inputSignal.signal });
  app.canvas.addEventListener('lostpointercapture', releasePointer, { signal: inputSignal.signal });

  app.canvas.addEventListener(
    'click',
    () => {
      if (raiding && document.pointerLockElement !== app.canvas) {
        app.canvas.requestPointerLock();
      }
    },
    { signal: inputSignal.signal },
  );

  window.addEventListener(
    'mousemove',
    event => {
      if (document.pointerLockElement !== app.canvas) return;
      yaw -= event.movementX * 0.0022;
      pitch = clamp(pitch - event.movementY * 0.0022, -1.45, 1.45);
    },
    { signal: inputSignal.signal },
  );

  function onKeydown(event: KeyboardEvent): void {
    if (event.repeat) return;
    if (event.code === 'KeyR') startReload();
    else if (event.code === 'KeyE') interact();
    else if (event.code === 'Tab') {
      event.preventDefault();
      toggleBag();
    } else if (event.code === 'KeyQ') useMed();
  }
  app.keyboard.on('keydown', onKeydown);

  // ---------- 帧更新 ----------

  function updateCasings(dt: number): void {
    for (const casing of casings) {
      if (!casing.active) continue;
      casing.vel.y -= 9.8 * dt;
      casing.mesh.position.addScaledVector(casing.vel, dt);
      if (casing.mesh.position.y < 0.03) {
        casing.mesh.position.y = 0.03;
        casing.vel.y *= -0.3;
        casing.vel.x *= 0.6;
        casing.vel.z *= 0.6;
      }
      casing.life -= dt;
      if (casing.life <= 0) {
        casing.active = false;
        casing.mesh.visible = false;
      }
    }
  }

  function update(dt: number): void {
    const delta = Math.min(dt, 0.1);
    if (raiding && !bagOpen) {
      updateMovement(delta);
      updateEnemies(delta);
      tryFire(delta);
      updateReload(delta);
      updateExtract(delta);
      elapsedRaid += delta;
      set('raidTime', elapsedRaid);
    } else {
      updateReload(delta);
    }

    // 视角与武器后座衰减。
    cameraKick = Math.max(0, cameraKick - delta * 6);
    viewKick = Math.max(0, viewKick - delta * 7);
    damageFlash = Math.max(0, damageFlash - delta * 3);
    camera.rotation.y = yaw;
    camera.rotation.x = pitch + cameraKick * 0.02;
    if (viewmodel) {
      viewmodel.pose.position.z = viewKick * 0.05;
      viewmodel.pose.rotation.x = viewKick * 0.08;
    }

    particles.update(delta);
    updateCasings(delta);

    if (hud && raiding) {
      const node = nearestLoot();
      hud.setPrompt(node ? `E 拾取：${node.def.name}` : '');
    }
  }

  function render(): void {
    app.renderer.render(scene, camera);
  }

  function onResize(viewWidth: number, viewHeight: number): void {
    camera.aspect = viewWidth / viewHeight;
    camera.updateProjectionMatrix();
  }

  function clearInput(): void {
    firing = false;
    lookPointers.clear();
    stick.clear();
  }

  function handleAction(type: string, params?: Record<string, unknown>): void {
    if (type === 'start-raid') {
      startRaid();
    } else if (type === 'restart') {
      backToBriefing();
    } else if (type === 'use-med') {
      useMed();
    } else if (type === 'toggle-bag') {
      toggleBag();
    } else if (type === 'action') {
      const action = params?.action as string | undefined;
      if (action === 'reload') startReload();
      else if (action === 'med') useMed();
      else if (action === 'bag') toggleBag();
      else if (action === 'interact') interact();
    } else if (type === 'hold') {
      const action = params?.action as string | undefined;
      const pressed = params?.pressed === true;
      if (action === 'fire') firing = pressed;
    }
  }

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    inputSignal.abort();
    stick.dispose();
    app.keyboard.off('keydown', onKeydown);
    teardownRaid();
    particles.dispose();
    casingGeo.dispose();
    casingMat.dispose();
    fxTexture.dispose();
    envTarget.dispose();
    disposeObject3D(scene);
    restoreRendererState(app.renderer, rendererState);
  }

  return {
    id: 'grayzone',
    update,
    render,
    onResize,
    handleAction,
    clearInput,
    destroy,
  };
}
