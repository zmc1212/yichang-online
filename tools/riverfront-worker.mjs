import { ImageBitmapLoader, Material, ShaderLib, ShaderMaterial, Texture } from 'three';
import { buildRiverfrontCity, clippedGround, loadSurfaces } from './riverfront-city.mjs';

const shaderIDs = {
  MeshStandardMaterial: 'standard', MeshPhysicalMaterial: 'physical', MeshBasicMaterial: 'basic',
  MeshLambertMaterial: 'lambert', MeshPhongMaterial: 'phong', PointsMaterial: 'points', SpriteMaterial: 'sprite',
};
const attribute = a => ({ array: a.array, itemSize: a.itemSize, normalized: a.normalized });
const sphere = value => value && [...value.center.toArray(), value.radius];

async function buildPacket(baseURL) {
  const textureURLs = new Map();
  const bitmapLoader = new ImageBitmapLoader().setOptions({ imageOrientation: 'none' });
  const maps = await loadSurfaces(undefined, async url => {
    // The bench builder samples this atlas into a procedural texture. Other source
    // images can be decoded directly in the receiving context.
    const image = new URL(url).pathname.endsWith('/wood-c.jpg') ? await bitmapLoader.loadAsync(url) : null;
    const map = new Texture(image);
    textureURLs.set(map.source.uuid, url);
    return map;
  }, baseURL);
  const { city, setLighting, sky } = await buildRiverfrontCity(maps);
  const meta = { geometries: {}, materials: {}, textures: {}, images: {}, shapes: {} };
  const sources = new Map();
  const effects = {};
  const materials = new Map();
  const attributes = [];
  const instanceBounds = {};
  const channels = [];

  function texture(map) {
    const { source } = map;
    sources.set(source.uuid, source);
    meta.images[source.uuid] = { uuid: source.uuid };
    map.toJSON(meta);
  }

  function registerUniforms(owner, uniforms, effect) {
    for (const [name, uniform] of Object.entries(uniforms)) {
      const value = uniform.value;
      if (value?.isTexture) texture(value);
      if (typeof value === 'number') channels.push({ id: owner, type: effect, name, read: () => uniform.value });
    }
  }

  setLighting(0, 0);
  texture(sky);
  city.traverse(node => {
    if (node.isLight) channels.push({ id: node.uuid, type: 'light', name: 'intensity', read: () => node.intensity });
    if (node.isInstancedMesh) {
      if (!node.boundingSphere) node.computeBoundingSphere();
      instanceBounds[node.uuid] = sphere(node.boundingSphere);
      for (const prop of [node.instanceMatrix, node.instanceColor]) {
        if (!prop) continue;
        attributes.push(prop.array);
        prop.toJSON = () => ({ ...attribute(prop), type: prop.array.constructor.name });
      }
    }
    const geometry = node.geometry;
    if (geometry && !meta.geometries[geometry.uuid]) {
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      const parts = Object.fromEntries(Object.entries(geometry.attributes).map(([name, value]) => [name, attribute(value)]));
      const index = geometry.index && attribute(geometry.index);
      for (const part of Object.values(parts)) attributes.push(part.array);
      if (index) attributes.push(index.array);
      meta.geometries[geometry.uuid] = { uuid: geometry.uuid, parts, index, groups: geometry.groups,
        range: geometry.drawRange, sphere: sphere(geometry.boundingSphere) };
    }
    for (const material of [node.material].flat()) if (material) materials.set(material.uuid, material);
  });

  for (const material of materials.values()) {
    for (const value of Object.values(material)) if (value?.isTexture) texture(value);
    for (const name of ['emissiveIntensity', 'opacity']) {
      if (typeof material[name] === 'number') channels.push({ id: material.uuid, type: 'material', name, read: () => material[name] });
    }
    if (material.uniforms) registerUniforms(material.uuid, material.uniforms, 'uniform');
    if (material.onBeforeCompile !== Material.prototype.onBeforeCompile) {
      const base = ShaderLib[shaderIDs[material.type]] ?? material;
      const shader = { vertexShader: base.vertexShader, fragmentShader: base.fragmentShader, uniforms: {} };
      material.onBeforeCompile(shader);
      registerUniforms(material.uuid, shader.uniforms, 'effect');
      effects[material.uuid] = { key: material.customProgramCacheKey(), shader };
    }
    material.toJSON(meta);
  }

  function sample(time, night) {
    setLighting(time, night);
    return channels.map(channel => channel.read());
  }
  const day = sample(0, 0), night = sample(0, 1), dayClock = sample(1, 0), nightClock = sample(1, 1);
  setLighting(0, 0);
  const animation = channels.flatMap(({ id, type, name }, i) => {
    const a = night[i] - day[i], b = dayClock[i] - day[i], c = nightClock[i] - night[i] - b;
    return a || b || c ? [{ id, type, name, day: day[i], a, b, c }] : [];
  });
  for (const { shader } of Object.values(effects)) {
    shader.uniforms = new ShaderMaterial({ uniforms: shader.uniforms }).toJSON(meta).uniforms;
  }
  const object = city.toJSON(meta).object;
  const images = {};
  const transfer = new Set(attributes.map(value => value.buffer));
  await Promise.all([...sources].map(async ([id, source]) => {
    const image = source.data;
    if (textureURLs.has(id)) images[id] = textureURLs.get(id);
    else if (image instanceof OffscreenCanvas) images[id] = await image.convertToBlob();
    else if (image?.data?.buffer) {
      transfer.add(image.data.buffer);
      images[id] = image;
    } else throw new Error('滨江地图包含无法传输的贴图');
  }));
  return { packet: { object, geometries: Object.values(meta.geometries), materials: Object.values(meta.materials),
    textures: Object.values(meta.textures), images, effects, animation, instanceBounds, sky: sky.uuid,
    clippedGround: [...clippedGround] }, transfer: [...transfer] };
}

if (typeof document === 'undefined') self.addEventListener('message', async ({ data }) => {
  try {
    const { packet, transfer } = await buildPacket(data.baseURL);
    self.postMessage({ packet }, transfer);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
});

export { buildRiverfrontCity, clippedGround, loadSurfaces };
