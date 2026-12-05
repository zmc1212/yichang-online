import { BufferAttribute, BufferGeometry, ImageBitmapLoader, ObjectLoader, Source, Sphere, Vector3 } from 'three';

function makeSphere(values) {
  return new Sphere(new Vector3().fromArray(values), values[3]);
}

function readAttribute({ array, itemSize, normalized }) {
  return new BufferAttribute(array, itemSize, normalized);
}

async function hydrate(data, work, bankClip) {
  const loader = new ObjectLoader();
  const bitmapOptions = { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
  const bitmapLoader = new ImageBitmapLoader().setOptions(bitmapOptions);
  const sources = Object.fromEntries(await Promise.all(Object.entries(data.images).map(async ([id, image]) => {
    if (typeof image === 'string') image = await bitmapLoader.loadAsync(image);
    else if (image instanceof Blob) image = await createImageBitmap(image, bitmapOptions);
    return [id, new Source(image)];
  })));
  const textures = loader.parseTextures(data.textures, sources);
  for (const map of Object.values(textures)) {
    map.needsUpdate = true;
    // The bitmaps are already oriented for WebGL by their decoder.
    if (map.image instanceof ImageBitmap) map.flipY = false;
  }
  const clipNames = new Set(data.clippedGround);
  const materials = {}, geometries = {}, effects = {}, nodes = {};
  await work.each(data.materials, record => {
    const id = record.uuid;
    const material = loader.parseMaterials([record], textures)[id];
    materials[id] = material;
    if (clipNames.has(material.name)) material.clippingPlanes = [bankClip];
    const effect = data.effects[id];
    if (!effect) return;
    const [parsed] = Object.values(loader.parseMaterials([{ ...effect.shader, uuid: id, type: 'ShaderMaterial' }], textures));
    const uniforms = effects[id] = parsed.uniforms;
    material.userData.preloadUniforms = uniforms;
    material.customProgramCacheKey = () => effect.key;
    material.onBeforeCompile = shader => {
      shader.vertexShader = effect.shader.vertexShader;
      shader.fragmentShader = effect.shader.fragmentShader;
      Object.assign(shader.uniforms, uniforms);
    };
  });

  await work.each(data.geometries, record => {
    const geometry = new BufferGeometry();
    geometry.uuid = record.uuid;
    geometries[record.uuid] = geometry;
    for (const [name, value] of Object.entries(record.parts)) geometry.setAttribute(name, readAttribute(value));
    if (record.index) geometry.setIndex(readAttribute(record.index));
    geometry.groups = record.groups;
    geometry.drawRange = record.range;
    geometry.boundingSphere = makeSphere(record.sphere);
  });

  function* records(root, parent) {
    yield [root, parent];
    if (root.type !== 'LOD') for (const child of root.children ?? []) yield* records(child, root.uuid);
  }

  await work.each(records(data.object), ([record, parent]) => {
    const input = record.type === 'LOD' ? record : { ...record, children: undefined };
    const object = loader.parseObject(input, geometries, materials, textures, {});
    if (parent) nodes[parent].add(object);
    object.traverse(child => {
      nodes[child.uuid] = child;
      if (data.instanceBounds[child.uuid]) child.boundingSphere = makeSphere(data.instanceBounds[child.uuid]);
    });
  });
  const city = nodes[data.object.uuid];
  loader.bindLightTargets(city);
  city.updateMatrixWorld(true);
  await work.each(Object.values(nodes), node => { node.matrixWorldAutoUpdate = false; });

  const animation = data.animation.map(({ id, type, name, day, a, b, c }) => {
    if (type === 'uniform' || type === 'effect') {
      const uniform = type === 'effect' ? effects[id][name] : materials[id].uniforms[name];
      return (time, night) => { uniform.value = day + a * night + (b + c * night) * time; };
    }
    const target = type === 'material' ? materials[id] : nodes[id];
    return (time, night) => { target[name] = day + a * night + (b + c * night) * time; };
  });
  return { city, sky: textures[data.sky], setLighting(time, night) {
    for (const animate of animation) animate(time, night);
  } };
}

export async function loadCity(work, bankClip) {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    const legacy = await import('./city-worker.js');
    const result = await legacy.buildRiverfrontCity(await legacy.loadSurfaces(), () => work.turn());
    result.city.traverse(node => {
      for (const material of [node.material].flat()) {
        if (legacy.clippedGround.has(material?.name)) material.clippingPlanes = [bankClip];
      }
    });
    return result;
  }
  const worker = new Worker(new URL('./city-worker.js', import.meta.url), { type: 'module', name: '长江夜航地图' });
  try {
    const data = await new Promise((resolve, reject) => {
      worker.addEventListener('error', event => reject(new Error(event.message)), { once: true });
      worker.addEventListener('messageerror', () => reject(new Error('滨江地图传输失败')), { once: true });
      worker.addEventListener('message', ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.packet), { once: true });
      worker.postMessage({ baseURL: document.baseURI });
    });
    return await hydrate(data, work, bankClip);
  } finally {
    worker.terminate();
  }
}
