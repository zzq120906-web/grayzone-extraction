import * as THREE from 'three';

export interface SpawnOpts {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  color: THREE.Color;
  life: number;
  size: number;
  col: number;
  row: number;
  gravity?: number;
}

export interface ParticlePool {
  spawn(opts: SpawnOpts): void;
  update(dt: number): void;
  clear(): void;
  dispose(): void;
}

const MAX_PARTICLES = 220;

/** 固定上限的粒子池：命中火花、硝烟、弹壳拖尾与撤离反馈共用。 */
export function createParticlePool(scene: THREE.Scene, texture: THREE.Texture): ParticlePool {
  const positions = new Float32Array(MAX_PARTICLES * 3);
  const colors = new Float32Array(MAX_PARTICLES * 3);
  const sizes = new Float32Array(MAX_PARTICLES);
  const lives = new Float32Array(MAX_PARTICLES);
  const tiles = new Float32Array(MAX_PARTICLES * 2);
  const velocities = new Float32Array(MAX_PARTICLES * 3);
  const gravities = new Float32Array(MAX_PARTICLES);
  const maxLives = new Float32Array(MAX_PARTICLES);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aLife', new THREE.BufferAttribute(lives, 1));
  geometry.setAttribute('aTile', new THREE.BufferAttribute(tiles, 2));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uRepeat: { value: new THREE.Vector2(0.25, 1 / 3) },
      uViewportHeight: { value: 720 },
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aLife;
      attribute vec2 aTile;
      varying vec3 vColor;
      varying float vLife;
      varying vec2 vTile;
      uniform float uViewportHeight;
      void main() {
        vColor = aColor;
        vLife = aLife;
        vTile = aTile;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uViewportHeight * 0.5 * projectionMatrix[1][1] / max(0.001, -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec2 uRepeat;
      varying vec3 vColor;
      varying float vLife;
      varying vec2 vTile;
      void main() {
        vec2 uv = vTile + uRepeat * vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y);
        vec4 tex = texture2D(uMap, uv);
        float alpha = tex.a * clamp(vLife, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(vColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  let cursor = 0;

  function spawn(opts: SpawnOpts): void {
    const i = cursor;
    cursor = (cursor + 1) % MAX_PARTICLES;
    positions[i * 3] = opts.position.x;
    positions[i * 3 + 1] = opts.position.y;
    positions[i * 3 + 2] = opts.position.z;
    velocities[i * 3] = opts.velocity.x;
    velocities[i * 3 + 1] = opts.velocity.y;
    velocities[i * 3 + 2] = opts.velocity.z;
    colors[i * 3] = opts.color.r;
    colors[i * 3 + 1] = opts.color.g;
    colors[i * 3 + 2] = opts.color.b;
    sizes[i] = opts.size;
    lives[i] = 1;
    maxLives[i] = opts.life;
    gravities[i] = opts.gravity ?? 0;
    tiles[i * 2] = opts.col * 0.25;
    tiles[i * 2 + 1] = (2 - opts.row) / 3;
  }

  function update(dt: number): void {
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const life = lives[i] ?? 0;
      if (life <= 0) continue;
      const maxLife = maxLives[i] ?? 1;
      const nextLife = life - dt / maxLife;
      if (nextLife <= 0) {
        lives[i] = 0;
        sizes[i] = 0;
        continue;
      }
      lives[i] = nextLife;
      const gravity = gravities[i] ?? 0;
      velocities[i * 3 + 1] = (velocities[i * 3 + 1] ?? 0) - gravity * dt;
      const vx = velocities[i * 3] ?? 0;
      const vy = velocities[i * 3 + 1] ?? 0;
      const vz = velocities[i * 3 + 2] ?? 0;
      positions[i * 3] = (positions[i * 3] ?? 0) + vx * dt;
      positions[i * 3 + 1] = (positions[i * 3 + 1] ?? 0) + vy * dt;
      positions[i * 3 + 2] = (positions[i * 3 + 2] ?? 0) + vz * dt;
      if ((positions[i * 3 + 1] ?? 0) < 0.03) {
        positions[i * 3 + 1] = 0.03;
        velocities[i * 3 + 1] = (velocities[i * 3 + 1] ?? 0) * -0.3;
      }
    }
    (geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geometry.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
    (geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (geometry.getAttribute('aLife') as THREE.BufferAttribute).needsUpdate = true;
    (geometry.getAttribute('aTile') as THREE.BufferAttribute).needsUpdate = true;
  }

  function clear(): void {
    lives.fill(0);
    sizes.fill(0);
  }

  function dispose(): void {
    scene.remove(points);
    geometry.dispose();
    material.dispose();
  }

  return { spawn, update, clear, dispose };
}
