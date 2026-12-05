import { build } from 'esbuild';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { threeRuntime } from './three-runtime.mjs';

function campusSurfaceUV(uv) {
  return '#include <uv_vertex>\n' + [
    ['MAP', 'vMapUv'], ['NORMALMAP', 'vNormalMapUv'], ['BUMPMAP', 'vBumpMapUv'],
    ['ROUGHNESSMAP', 'vRoughnessMapUv'], ['AOMAP', 'vAoMapUv'],
  ].map(([macro, variable]) => '#ifdef USE_' + macro + '\n' + variable + '=' + uv + ';\n#endif\n').join('');
}

// Export the campus geometry and survey code. Keep it in a private namespace
// and let the host game provide the renderer, camera, loading and controls.
export async function importCampus(source, assets) {
  const out = join(assets, 'regions', 'ctgu', 'native');
  const read = path => readFile(join(source, path), 'utf8');
  const html = await read('index.html');
  const base = [...html.matchAll(/<script defer src="((?:src|data)\/[^"?]+\.js)(?:\?[^"]+)?"/g)]
    .map(([, path]) => path);
  const first = base.indexOf('data/campus.js'), last = base.indexOf('src/walk-reflections.js');
  if (first < 0 || last < first) throw new Error('校园北门资源顺序已变更');
  const definitions = await read('src/scene-assets.js');
  const walk = definitions.match(/\bwalk:\s*\[([\s\S]*?)\]/)?.[1];
  if (!walk) throw new Error('校园沿线资源清单缺失');
  const approach = [...walk.matchAll(/"([^"?]+\.js)/g)].map(([, path]) => path);
  const walking = await read('src/walk.js');
  const terrain = walking.match(/function\* buildDistantTerrain\(scene\) \{[\s\S]*?\n  \}(?=\s+function create\()/)?.[0];
  if (!terrain) throw new Error('校园外围地形导出接口已变更');

  function adapt(code, path) {
    let updated = code
      .replace(/\bwindow\.(?=(?:Campus|CAMPUS|CTGU_|THREE|loadCampusAsset|bakeCampus|plantCampus)\w*)/g, 'campusExport.')
      .replace(/(?<!\.)\b(CAMPUS|CampusJiuzhang|CampusYifuDetails)\.(?=\w)/g, 'campusExport.$1.')
      .replaceAll('.encoding', '.colorSpace')
      .replaceAll('.sRGBEncoding', '.SRGBColorSpace')
      .replaceAll('.LinearEncoding', '.NoColorSpace')
      .replaceAll('<encodings_fragment>', '<colorspace_fragment>')
      .replaceAll('<output_fragment>', '<opaque_fragment>')
      .replaceAll('"#include <uv_vertex>\\nvUv="+options.uv+";"', 'campusSurfaceUV(options.uv)')
      .replace(/(?<![\w$])vUv\b|(?<=\\n)vUv\b/g, 'vMapUv')
      .replaceAll('const scene=new T.Scene();scene.name="北大门广场";', 'const scene=new T.Group();scene.name="北大门广场";');
    if (path === 'src/walk-landscape.js') {
      updated = updated.replace(
        /const seesReflection=camera=>!camera\.userData\.softwareWalk &&\s*\(camera\.userData\.smoothWalk\?nearby:visibleFrom\)\(camera\) && camera\.position\.y>level;/,
        [
          'const view = { position: new T.Vector3() }, worldSurface = new T.Vector3();',
          'function campusRoot() {',
          '  let node = mesh.parent;',
          '  while (node && !node.userData.campusLocal) node = node.parent;',
          '  return node;',
          '}',
          'function seesReflection(camera) {',
          '  view.position.copy(camera.position);',
          '  const local = campusRoot()?.userData.campusLocal;',
          '  if (local) view.position.applyMatrix4(local);',
          '  return !camera.userData.softwareWalk && view.position.y > level &&',
          '    (camera.userData.smoothWalk ? nearby : visibleFrom)(view);',
          '}',
        ].join('\n'),
      ).replace('mirror.position.y = 2 * level - mirror.position.y;',
        'const region = campusRoot();\n' +
        'const height = region ? worldSurface.set(0, level, 0).applyMatrix4(region.matrixWorld).y : level;\n' +
        'plane.constant = -height;\nmirror.position.y = 2 * height - mirror.position.y;');
    }
    return updated;
  }
  await mkdir(out, { recursive: true });
  const pack = async (name, paths, body = '', extra = '') => {
    const scripts = await Promise.all(paths.map(async path => adapt(await read(path), path)));
    await build({
      stdin: { contents: body + 'export function install(campusExport) {\n' + scripts.join('\n;\n') + extra + '\n}', sourcefile: name },
      outfile: join(out, name), bundle: true, format: 'esm', minify: true, target: 'es2021',
      plugins: [threeRuntime],
    });
  };
  const lazy = {
    'data/north-gate-reference.js': 'north-gate-reference.js',
    'data/ningju-reflection.js': 'ningju-reflection.js',
    'data/reflection-probes.js': 'reflection-probes.js',
    'data/bio-history-photos.js': 'bio-history-photos.js',
    'data/bio-relief-imagery.js': 'bio-relief-imagery.js',
    'data/plaza-surfaces.js': 'plaza-surfaces.js',
    'data/yifu-details.js': 'yifu-details.js',
    'src/rock-texture.js': 'rock-texture.js',
  };
  await Promise.all([
    pack('gate.js', base.slice(first, last + 1), `
      import * as THREE from 'three';
      ${campusSurfaceUV.toString()}
      const sources = ${JSON.stringify(lazy)};
      export function createCampusAssets() {
        const map = { THREE };
        const requests = new Map();
        const failures = new Map();
        function request(name) {
          if (!requests.has(name)) {
            const url = new URL(name, import.meta.url);
            if (failures.has(name)) url.searchParams.set('retry', failures.get(name));
            const promise = import(url.href).then(module => module.install(map)).catch(error => {
              requests.delete(name);
              failures.set(name, (failures.get(name) ?? 0) + 1);
              throw error;
            });
            requests.set(name, promise);
          }
          return requests.get(name);
        }
        map.loadCampusAsset = path => {
          const file = sources[path.split('?')[0]];
          if (!file) throw new Error('未导出的校园资源：' + path);
          return request(file);
        };
        map.CampusSceneAssets = { load: group => ({
          walk: () => request('approach.js'),
          yifu: () => map.loadCampusAsset('data/yifu-details.js'),
          plaza: () => map.loadCampusAsset('data/plaza-surfaces.js'),
        })[group]() };
        install(map);
        return map;
      }
    `),
    pack('approach.js', approach, '', '\nconst T = campusExport.THREE;\n' +
      adapt(terrain) + '\ncampusExport.buildDistantTerrain = buildDistantTerrain;'),
    ...Object.entries(lazy).map(([path, name]) => pack(name, [path])),
  ]);
}
