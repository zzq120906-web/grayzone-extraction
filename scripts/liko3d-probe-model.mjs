const MAX_BYTES = 100 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const DECODER_REQUIRED_EXTENSIONS = new Set([
  'EXT_meshopt_compression',
  'KHR_meshopt_compression',
  'KHR_draco_mesh_compression',
  'KHR_texture_basisu',
]);
const SUPPORTED_REQUIRED_EXTENSIONS = new Set([
  'KHR_lights_punctual',
  'KHR_materials_anisotropy',
  'KHR_materials_clearcoat',
  'KHR_materials_dispersion',
  'KHR_materials_emissive_strength',
  'KHR_materials_ior',
  'KHR_materials_iridescence',
  'KHR_materials_sheen',
  'KHR_materials_specular',
  'KHR_materials_transmission',
  'KHR_materials_unlit',
  'KHR_materials_volume',
  'KHR_mesh_quantization',
  'KHR_texture_transform',
  'EXT_materials_bump',
  'EXT_mesh_gpu_instancing',
  'EXT_texture_avif',
  'EXT_texture_webp',
]);

function fail(message) {
  const error = String(message)
    .replace(/https?:\/\/\S+/gi, '<url>')
    .replace(/\s+/g, ' ')
    .slice(0, 500);
  process.stdout.write(`${JSON.stringify({ status: 'FAIL', error })}\n`);
  process.exitCode = 1;
}

function parseUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

async function download(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status}`);
    }
    const length = Number(response.headers.get('content-length') || 0);
    if (length > MAX_BYTES) {
      await response.body.cancel();
      throw new Error('model exceeds 100 MB');
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of response.body) {
      total += chunk.length;
      if (total > MAX_BYTES) {
        throw new Error('model exceeds 100 MB');
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  } finally {
    clearTimeout(timer);
  }
}

function parseGlb(buffer) {
  if (buffer.length < 20) {
    throw new Error('invalid GLB header');
  }
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC || view.getUint32(4, true) !== 2) {
    throw new Error('only GLB version 2 is supported');
  }
  if (view.getUint32(8, true) !== buffer.length) {
    throw new Error('GLB length does not match file size');
  }
  let jsonBytes;
  let binaryBytes;
  for (let offset = 12; offset < buffer.length; ) {
    if (offset + 8 > buffer.length) throw new Error('GLB chunk header is truncated');
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const end = offset + 8 + chunkLength;
    if (chunkLength % 4 !== 0 || end > buffer.length) {
      throw new Error('GLB chunk is misaligned or truncated');
    }
    if (offset === 12 && chunkType !== JSON_CHUNK) throw new Error('GLB must start with JSON');
    if (chunkType === JSON_CHUNK) {
      if (jsonBytes) throw new Error('GLB contains duplicate JSON chunks');
      jsonBytes = buffer.subarray(offset + 8, end);
    } else if (chunkType === BIN_CHUNK) {
      if (binaryBytes) throw new Error('GLB contains duplicate binary chunks');
      binaryBytes = buffer.subarray(offset + 8, end);
    }
    offset = end;
  }
  const json = JSON.parse(
    jsonBytes
      .toString('utf8')
      .replace(/\u0000+$/g, '')
      .trim()
  );
  if (!json || typeof json !== 'object' || Array.isArray(json) || json.asset?.version !== '2.0') {
    throw new Error('glTF asset version must be 2.0');
  }
  const buffers = Array.isArray(json.buffers) ? json.buffers : [];
  if (buffers.length > 1 || buffers.some(item => typeof item?.uri === 'string')) {
    throw new Error('GLB must not reference external buffers');
  }
  const images = Array.isArray(json.images) ? json.images : [];
  if (images.some(item => typeof item?.uri === 'string' && !item.uri.startsWith('data:'))) {
    throw new Error('GLB must not reference external images');
  }
  const declaredBufferLength = buffers[0]?.byteLength ?? 0;
  if (
    !Number.isInteger(declaredBufferLength) ||
    declaredBufferLength < 0 ||
    (declaredBufferLength > 0 && (!binaryBytes || binaryBytes.length < declaredBufferLength)) ||
    (binaryBytes && binaryBytes.length - declaredBufferLength > 3)
  ) {
    throw new Error('GLB binary chunk is missing or truncated');
  }
  for (const bufferView of json.bufferViews || []) {
    const offset = bufferView.byteOffset ?? 0;
    if (
      bufferView.buffer !== 0 ||
      !Number.isInteger(offset) ||
      offset < 0 ||
      !Number.isInteger(bufferView.byteLength) ||
      bufferView.byteLength < 0 ||
      offset + bufferView.byteLength > declaredBufferLength
    ) {
      throw new Error('GLB bufferView exceeds the embedded buffer');
    }
  }
  return json;
}

function readAnimations(json) {
  const accessors = Array.isArray(json.accessors) ? json.accessors : [];
  const names = new Set();
  return (Array.isArray(json.animations) ? json.animations : []).map((animation, index) => {
    let duration = 0;
    if (
      !Array.isArray(animation.samplers) ||
      animation.samplers.length === 0 ||
      !Array.isArray(animation.channels) ||
      animation.channels.length === 0
    ) {
      throw new Error('Animation must contain samplers and channels');
    }
    for (const sampler of Array.isArray(animation.samplers) ? animation.samplers : []) {
      const accessor = accessors[sampler.input];
      const minimum = accessor?.min?.[0];
      const maximum = accessor?.max?.[0];
      if (
        accessor?.type !== 'SCALAR' ||
        accessor?.componentType !== 5126 ||
        !Number.isFinite(minimum) ||
        !Number.isFinite(maximum) ||
        minimum < 0 ||
        maximum < minimum
      ) {
        throw new Error('Animation input accessor requires valid min/max time bounds');
      }
      duration = Math.max(duration, maximum);
    }
    const name = typeof animation.name === 'string' && animation.name ? animation.name : `animation_${index}`;
    if (names.has(name)) throw new Error('Animation names must be unique for unambiguous clip binding');
    names.add(name);
    return { name, duration };
  });
}

function inspectModel(json) {
  const accessors = Array.isArray(json.accessors) ? json.accessors : [];
  const meshes = Array.isArray(json.meshes) ? json.meshes : [];
  const requiredExtensions = new Set(
    Array.isArray(json.extensionsRequired) ? json.extensionsRequired.filter(item => typeof item === 'string') : []
  );
  const visitExtensions = value => {
    if (!value || typeof value !== 'object') return;
    for (const name of Object.keys(value.extensions || {})) {
      if (DECODER_REQUIRED_EXTENSIONS.has(name)) requiredExtensions.add(name);
    }
    for (const child of Object.values(value)) {
      if (Array.isArray(child)) child.forEach(visitExtensions);
      else if (child && typeof child === 'object') visitExtensions(child);
    }
  };
  visitExtensions(json);
  const unsupportedExtensions = [...requiredExtensions].filter(extension => DECODER_REQUIRED_EXTENSIONS.has(extension));
  if (unsupportedExtensions.length) {
    throw new Error(`GLB requires unsupported decoder extensions: ${unsupportedExtensions.join(', ')}`);
  }
  const unknownRequired = [...requiredExtensions].filter(extension => !SUPPORTED_REQUIRED_EXTENSIONS.has(extension));
  if (unknownRequired.length) {
    throw new Error(`GLB requires unconfigured extensions: ${unknownRequired.join(', ')}`);
  }

  let vertices = 0;
  let triangles = 0;
  let primitives = 0;
  for (const mesh of meshes) {
    for (const primitive of Array.isArray(mesh.primitives) ? mesh.primitives : []) {
      primitives += 1;
      const positionAccessor = accessors[primitive.attributes?.POSITION];
      const vertexCount = Number(positionAccessor?.count || 0);
      if (!Number.isInteger(vertexCount) || vertexCount <= 0 || positionAccessor?.type !== 'VEC3') {
        throw new Error('Mesh primitive requires a non-empty VEC3 POSITION accessor');
      }
      vertices += Number.isFinite(vertexCount) ? vertexCount : 0;
      const indexCount = Number(accessors[primitive.indices]?.count || vertexCount);
      const count = Number.isFinite(indexCount) ? indexCount : 0;
      const mode = primitive.mode ?? 4;
      if (mode === 4) triangles += Math.floor(count / 3);
      if (mode === 5 || mode === 6) triangles += Math.max(0, count - 2);
    }
  }
  const sceneIndex = json.scene ?? 0;
  if (
    !Array.isArray(json.scenes) ||
    !Array.isArray(json.nodes) ||
    !Number.isInteger(sceneIndex) ||
    sceneIndex < 0 ||
    sceneIndex >= json.scenes.length
  ) {
    throw new Error('GLB requires scene/node arrays and a valid default scene index');
  }
  const scene = json.scenes[sceneIndex];
  const pending = Array.isArray(scene?.nodes) ? [...scene.nodes] : [];
  const visited = new Set();
  let hasGeometry = false;
  while (pending.length > 0) {
    const index = pending.pop();
    if (!Number.isInteger(index) || index < 0 || !json.nodes?.[index]) {
      throw new Error('GLB default scene references an invalid node');
    }
    if (visited.has(index)) continue;
    visited.add(index);
    const node = json.nodes[index];
    if (node.mesh !== undefined) {
      if (!Number.isInteger(node.mesh) || !meshes[node.mesh]?.primitives?.length) {
        throw new Error('GLB scene node references invalid mesh geometry');
      }
      hasGeometry = true;
    }
    if (node.children !== undefined && !Array.isArray(node.children)) {
      throw new Error('GLB node children must be an array');
    }
    for (const child of node.children || []) pending.push(child);
  }
  if (primitives === 0 || !hasGeometry) {
    throw new Error('GLB default scene has no reachable model geometry');
  }

  const inspection = {
    nodes: Array.isArray(json.nodes) ? json.nodes.length : 0,
    meshes: meshes.length,
    primitives,
    vertices,
    triangles,
    materials: Array.isArray(json.materials) ? json.materials.length : 0,
    textures: Array.isArray(json.textures) ? json.textures.length : 0,
    images: Array.isArray(json.images) ? json.images.length : 0,
  };
  const warnings = [];
  if (json.extensionsUsed?.includes('EXT_mesh_gpu_instancing')) {
    warnings.push('geometry counts exclude GPU instance multiplicity; inspect the rendered model budget');
  }
  // Per-model mobile budget (spec default: hero 10k, enemy 5k); larger files need instancing/LOD reasoning.
  if (inspection.triangles > 20_000) warnings.push('triangle count exceeds 20000 per-model mobile budget');
  if (inspection.nodes > 1000) warnings.push('node count exceeds 1000');
  if (inspection.materials > 64) warnings.push('material count exceeds 64');
  if (inspection.textures > 32) warnings.push('texture count exceeds 32');
  return { inspection, warnings };
}

const urlArg = process.argv.indexOf('--url');
const rawUrl = urlArg >= 0 ? process.argv[urlArg + 1] : '';
const url = parseUrl(rawUrl);
if (!url) {
  fail('a valid HTTP(S) --url is required');
} else {
  try {
    const buffer = await download(url);
    const json = parseGlb(buffer);
    const { inspection, warnings } = inspectModel(json);
    process.stdout.write(
      `${JSON.stringify({
        status: 'PASS',
        meta: {
          format: 'glb',
          byteLength: buffer.length,
          upAxis: 'y',
          forwardAxis: 'unknown',
          unitScale: 1,
          animations: readAnimations(json),
        },
        inspection,
        warnings,
      })}\n`
    );
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}
