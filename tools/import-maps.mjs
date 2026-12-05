import { importCampus } from './import-campus.mjs';
import { build } from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { insidePlayArea, riverPoint, seamZ } from '../src/world/coordinates.js';
import { oldTrunkCells, registerSalonTrees } from './salon-trees.mjs';
import { bakeStreetGround } from './street-clearance.mjs';
import { buildStorefronts, buildRiverMouth } from './frontages/model.mjs';
import { trimShopOverlaps } from './frontages/trim.mjs';
import { threeRuntime } from './three-runtime.mjs';

const game = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const workspace = resolve(args.find(arg => !arg.startsWith('--')) || join(game, '..'));
const street = join(workspace, 'yichang-erma-road/assets');
const night = join(workspace, 'yichang-river-night');
const assets = process.env.YICHANG_MAP_OUTPUT ? resolve(process.env.YICHANG_MAP_OUTPUT) : join(game, 'assets');
const json = async path => JSON.parse(await readFile(path, 'utf8'));

async function put(path, data) {
  const target = join(assets, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, data);
}

async function copy(from, path) {
  const target = join(assets, path);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(from, target);
}

async function glb(path) {
  const source = join(street, path);
  const raw = await readFile(source);
  const model = JSON.parse(raw.toString('utf8', 20, 20 + raw.readUInt32LE(12)));
  if (['district-walk.glb', 'blocks/-1_-1-2.glb', 'blocks/-2_-1.glb', 'blocks/-2_0-0.glb',
    'blocks/-2_0-2.glb', 'blocks/-2_0-3.glb'].includes(path)) {
    await put('regions/erma/' + path, await trimShopOverlaps(raw));
  } else {
    await copy(source, 'regions/erma/' + path);
  }
  for (const { uri } of model.images || []) {
    if (!uri || uri.startsWith('data:')) continue;
    const dependency = join(dirname(path), decodeURIComponent(uri));
    if (dependency.startsWith('..')) throw new Error(`街景贴图超出资产目录 ${dependency}`);
    await copy(join(street, dependency), 'regions/erma/' + dependency);
  }
}

function cropGround(raw, meta) {
  // The PNG retains surveyed heights beneath tree collisions. The source
  // site's packed streaming format intentionally zeros those closed cells.
  const { data, width, height } = PNG.sync.read(raw);
  const origin = [-260, -67], columns = 821, rows = 761;
  const ox = Math.round((origin[0] - meta.origin[0]) / meta.step);
  const oz = Math.round((origin[1] - meta.origin[1]) / meta.step);
  const cropped = new Uint16Array(columns * rows);
  const isOpen = offset => data[offset + 2] === 255 && data[offset + 3] !== 0;
  const formerTrees = oldTrunkCells(meta, width, (x, z) => isOpen(4 * (z * width + x)));
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const x = col + ox, z = row + oz;
      if (x < 0 || z < 0 || x >= width || z >= height) continue;
      const [rx, rz] = riverPoint(origin[0] + col * meta.step, origin[1] + row * meta.step);
      // A one-metre overlap keeps nearest-cell queries continuous at the seam.
      if (!insidePlayArea(rx, rz, 1) || rz > seamZ(rx) + 1) continue;
      const index = z * width + x, offset = 4 * index;
      if (isOpen(offset) || formerTrees.has(index)) {
        cropped[row * columns + col] = data.readUInt16BE(offset);
      }
    }
  }
  return { floors: cropped, ground: { origin, columns, rows, step: meta.step } };
}

async function streetPack() {
  const streetInfo = await json(join(street, 'streets.json'));
  const stream = await json(join(street, 'streaming.json'));
  const { floors, ground } = cropGround(await readFile(join(street, 'walk-ground.png')), streetInfo.ground);
  const { origin, columns, rows, step } = ground;
  const sightlines = stream.sightlines.filter(line => !line.shot).map(({ from, radius, points }) => ({
    from, radius, files: stream.parts.filter(part => points.some(([x, z]) =>
      x >= part.x && z >= part.z && x < part.x + part.size && z < part.z + part.size)).map(part => part.file),
  }));
  // The two sidewalks look obliquely across coarse-block boundaries.
  // Keep the opposite flank visible while walking the block in either direction.
  sightlines.push(
    { from: [-114, -24], to: [-147, 9], radius: 21, files: ['-2_-1.glb', '-1_-1-2.glb'] },
    { from: [-122, -13], to: [-147, 9], radius: 18, files: ['-1_0-0.glb', '-2_0-2.glb'] },
    { from: [-147, 9], to: [-177, 43], radius: 22,
      files: ['-2_-1.glb', '-2_0-0.glb', '-2_0-2.glb', '-2_0-3.glb'] },
    { from: [-177, 43], to: [-197, 64], radius: 20,
      files: ['-2_0-0.glb', '-2_0-2.glb', '-2_0-3.glb'] },
  );
  // A visitor can turn off the guide. Import every fine block with reachable
  // ground, plus the two surveyed views down the street from Manyi.
  const blocks = stream.parts.filter(({ file, x, z, size }) => {
    if (sightlines.some(line => line.files.includes(file))) return true;
    const left = Math.max(0, Math.ceil((x - origin[0]) / step));
    const right = Math.min(columns, Math.ceil((x + size - origin[0]) / step));
    const top = Math.max(0, Math.ceil((z - origin[1]) / step));
    const bottom = Math.min(rows, Math.ceil((z + size - origin[1]) / step));
    for (let row = top; row < bottom; row++) {
      for (let col = left; col < right; col++) if (floors[row * columns + col]) return true;
    }
    return false;
  });
  const opening = Object.values(streetInfo.manyiAppearances).flatMap(cell =>
    [cell.opening, cell.beforeSpring].filter(Boolean));
  const trees = streetInfo.trees.filter(([, , , x, , z]) => {
    const [rx, rz] = riverPoint(x, z);
    return insidePlayArea(rx, rz, 35) && rz < seamZ(rx);
  });
  const cameras = await json(join(street, 'cameras.json'));
  const salonTrees = registerSalonTrees(trees, cameras.views['manyi-near-aerial'], ground, floors);
  const nearTreeModels = { salon: streetInfo.treeModels['1'], river: streetInfo.treeModels['3'] };
  const treeModels = Object.fromEntries([...new Set(trees.map(row => String(row[2])))].map(type => [
    type, type === 'salon' ? stream.treeMid['1'] : stream.treeMid[type] || streetInfo.treeModels[type],
  ]));
  treeModels.river = stream.treeMid['3'];
  const files = [
    'district-walk.glb', 'details-walk.glb', 'blocks/continuous-ground.glb',
    ...new Set([...blocks.map(part => part.file), ...opening, ...Object.values(treeModels), ...Object.values(nearTreeModels)]
      .map(name => 'blocks/' + name)),
  ];
  for (const file of files) await glb(file);
  const fronts = 'riverside-shops.glb';
  const riverShops = 'avenue-storefronts.glb';
  const grade = ({ x, z }) => {
    const col = Math.round((x - origin[0]) / step), row = Math.round((z - origin[1]) / step);
    const cm = floors[row * columns + col];
    if (!cm) throw new Error('店面定高点缺少步道 ' + [x, z]);
    return cm / 100 - 100;
  };
  const prints = await Promise.all(['flower-fascia.jpg', 'adjacent-print.png', 'florist-fittings.png']
    .map(file => readFile(join(game, 'tools/frontages', file))));
  await put('regions/erma/blocks/' + fronts, buildStorefronts(grade, ...prints));
  const facing = await readFile(join(game, 'tools/frontages/river-corner-tile.jpg'));
  await put('regions/erma/blocks/' + riverShops, buildRiverMouth(grade, facing));
  // 1000x300 crops, 125° horizontal field, pitch -9°. In the two left views
  // (26154019 / 26141209) the paired roots are (491,232)/(52,223) and
  // (801,232)/(285,221). Register to the inland party wall by (-4.42,+3)m.
  // On the right, sight the two distinct trunks from 26195079, 26174849
  // and 26154019 towards the mapped corner (-175.36,62.80). With HFOV 92°,
  // pitch -3°, 980x265, their feet fall at x=226/369/507 and 516/610/577.
  // The three bearing lines agree to 9 cm. The 2022-12-30 Maxar exposure
  // independently places canopy over the end of this row.
  const riverTrees = [[-179.07, 38.37, 1.48, 1.26], [-174.90, 34.72, 1.35, 1.20],
    [-174.76, 55.68, 1.05, 1.10], [-179.37, 60.73, 0.86, 1.10]].map(([x, z, spread, rise]) =>
    [Math.floor(x / 130), Math.floor(z / 130), 'river', x, grade({ x, z }), z, 0, spread, rise, spread]);
  trees.push(...riverTrees);
  // These two facing rows share one small streamable block and their source
  // footpaths. The old buildings remain visible while its detail is prepared.
  blocks.push({ file: riverShops, x: -197.5, z: 6.25, size: 61 });
  sightlines.push({ from: [-147, 9], to: [-197, 64], radius: 23, files: [riverShops] });
  const sourceProbes = await json(join(street, 'reflection-probes.json'));
  const reflections = [];
  for (const name of ['junction', 'terrace']) {
    const file = 'reflection-' + name + '.jpg';
    const { origin, distance, materials } = sourceProbes[name];
    await copy(join(street, 'surfaces', file), 'regions/erma/' + file);
    reflections.push({ file, origin, distance, materials });
  }
  const riverProbe = 'river-mouth-light.jpg';
  await copy(join(game, 'tools/frontages', riverProbe), 'regions/erma/' + riverProbe);
  reflections.push({ file: riverProbe, block: 'blocks/' + riverShops, origin: [-170.88, 2.00, 38.57],
    distance: 23, materials: ['River display glass', 'River entry glass'] });
  await copy(join(street, 'surfaces/manyi-opening-sky.jpg'), 'regions/erma/opening-sky.jpg');
  await copy(join(street, 'surfaces/daylight.jpg'), 'regions/erma/daylight.jpg');
  await copy(join(street, 'manyi-entry.webp'), 'regions/erma/start.webp');
  const solidModels = [...blocks.map(part => part.file), ...opening].map(name => join(assets, 'regions/erma/blocks', name));
  solidModels.push(join(assets, 'regions/erma/blocks', fronts));
  const { clearance, paving, junction } = await bakeStreetGround(ground, floors, solidModels, [
    [join(street, 'blocks', nearTreeModels.salon), salonTrees],
    [join(street, 'blocks', nearTreeModels.river), riverTrees],
  ]);
  await put('regions/erma/clearance.gz', gzipSync(clearance));
  await put('regions/erma/junction.gz', gzipSync(paving));
  await put('regions/erma/ground.gz', gzipSync(Buffer.from(floors.buffer)));
  await put('regions/erma/region.json', JSON.stringify({
    ground, clearance: 'clearance.gz', junction: { ...junction, file: 'junction.gz' },
    blocks, opening: [...opening, fronts], sightlines, trees, treeModels, nearTreeModels, reflections, daySky: 'opening-sky.jpg',
    obstacles: streetInfo.manyiObstacles.opening,
  }));
}

async function riverPack() {
  const bankSource = join(game, 'src/world/bank-crossing.js');
  const surveyPlugin = {
    name: 'erma-registered-bank',
    setup(plugin) {
      plugin.onResolve({ filter: /^@erma-bank$/ }, () => ({ path: bankSource }));
      plugin.onLoad({ filter: /[\\/]vegetation\.js$/ }, async ({path}) => {
        if (path !== join(night,'src','vegetation.js')) return;
        const source = await readFile(path,'utf8');
        const hook = 'function tuft(center,width,height,depth,count,tint,visible=true) {';
        if (!source.includes(hook)) throw new Error('夜航植被导入接口已变更');
        const cleared = source.replace(hook, hook+'\n    visible = visible && !insidePassage(center[0],center[2],width+1);');
        return {contents:"import {insidePassage} from '@erma-bank';\n"+cleared,resolveDir:dirname(path)};
      });
      plugin.onLoad({ filter: /[\\/]walking-shore\.js$/ }, async ({ path }) => {
        const source = await readFile(path, 'utf8');
        const bench = 'if(x>995&&x<1160||portDeckWeight(x)>0) continue;';
        if (!source.includes(bench)) throw new Error('夜航步道设施导入接口已变更');
        return { contents: "import {railStart,railEnd} from '@erma-bank';\n" +
          source.replace(bench, 'if(x>=railStart-2&&x<=railEnd+2) continue;\n    ' + bench), resolveDir: dirname(path) };
      });
      plugin.onLoad({ filter: /[\\/]src[\\/]city\.js$/ }, async ({ path }) => {
        if (path !== join(night, 'src', 'city.js')) return;
        const source = await readFile(path, 'utf8');
        const hooks = [
          ['export const park = x => ', 'const coarsePark = x => '],
          ['const baseZ=THREE.MathUtils.lerp(top,toe,THREE.MathUtils.lerp(fraction,bridgeFraction,bridge));',
            'const baseZ=passageSection(x,index,THREE.MathUtils.lerp(top,toe,THREE.MathUtils.lerp(fraction,bridgeFraction,bridge)));'],
          ['export const pathY =', 'export const park = x => registeredPark(x, coarsePark(x));\nexport const pathY ='],
          ['if(portDeckWeight(x)===1)continue;', 'if(portDeckWeight(x)===1 || (x >= bankStart-4 && x <= bankEnd+4))continue;'],
          ['else if(!inCourt&&(x<1034||x>1137))', 'else if(!inCourt&&(x<bankStart-4||x>bankEnd+4)&&(x<1034||x>1137))'],
          ['if(x<upstream[0]||x>downstream[0])markers.push', 'if((x<bankStart-4||x>bankEnd+4)&&(x<upstream[0]||x>downstream[0]))markers.push'],
          ['if((x<-45||x>61)&&(x<1034||x>1137))', 'if((x<bankStart-4||x>bankEnd+4)&&(x<-45||x>61)&&(x<1034||x>1137))'],
        ];
        let contents = source;
        for (const [original, replacement] of hooks) {
          if (!contents.includes(original)) throw new Error('夜航岸线导入接口已变更 ' + original);
          contents = contents.replace(original, replacement);
        }
        return { contents: "import { railStart as bankStart, railEnd as bankEnd, registeredPark, passageSection } from '@erma-bank';\n" + contents, resolveDir: dirname(path) };
      });
    },
  };
  const code = `
    import { bankSection, north, south, road, walkGround, park } from "./city.js";
    import { walkZ } from "./walk-layout.js";
    export function section(x) {
      return [road(x), walkZ(x), north(x), south(x), park(x),
        ...Array.from({length:9}, (_,i) => bankSection(x)(i)).flat(),
        walkGround(x, walkZ(x))];
    }
  `;
  const compiled = await build({
    stdin: { contents: code, resolveDir: join(night, 'src') },
    bundle: true, write: false, format: 'esm', platform: 'node', plugins: [surveyPlugin],
    nodePaths: [join(game, 'node_modules')],
  });
  const { section } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].contents).toString('base64'));
  const start = -480, step = 4, end = 3752;
  const sections = Array.from({ length: (end - start) / step + 1 }, (_, index) =>
    section(start + index * step).map(value => +value.toFixed(3)));
  await put('regions/river/shore.json', JSON.stringify({ start, step, sections }));
  await copy(join(night, 'src/terrain.json'), 'regions/river/terrain.json');
  const riverSource = name => join(night, 'src', name + '.js');
  const modules = ['city', 'world', 'surfaces', 'river', 'geometry', 'walk-layout', 'bridge-layout', 'bridge-pylons',
    'bridge-structure', 'bridge-finishes', 'bridge-lighting', 'pavilion-landscape'];
  const aliases = Object.fromEntries(modules.map(name => ['@river/' + name, riverSource(name)]));
  const bundleOptions = {
    outdir: join(assets, 'regions/river'),
    nodePaths: [join(game, 'node_modules')],
    assetNames: 'materials/[name]', publicPath: './assets/regions/river',
    loader: { '.webp': 'file', '.png': 'file', '.jpg': 'file', '.hdr': 'file' },
    bundle: true, minify: true, format: 'esm', target: 'es2021', alias: aliases,
  };
  await build({
    ...bundleOptions, entryPoints: { original: join(game, 'tools/riverfront-entry.mjs') },
    external: ['./city-worker.js'], plugins: [threeRuntime, {
      name: 'river-reflection-layer',
      setup(plugin) {
        plugin.onLoad({ filter: /[\\/]src[\\/]river\.js$/ }, async ({ path }) => {
          if (resolve(path) !== resolve(riverSource('river'))) return;
          const source = await readFile(path, 'utf8');
          const signature = 'function reflect(camera, exact = false) {';
          const result = 'return { driver, resize, reflect, invalidate };';
          if (!source.includes(signature) || !source.includes(result)) throw new Error('夜航倒影入口有变');
          const contents = source.replace(signature, 'function reflect(camera, exact = false, layer = 0) {\n    mirrored.layers.set(layer);')
            .replace(result, 'return { driver, resize, reflect, invalidate, reflectionTarget: reflection };');
          return { contents, resolveDir: dirname(path) };
        });
      },
    }],
  });
  await build({
    ...bundleOptions, entryPoints: { 'city-worker': join(game, 'tools/riverfront-worker.mjs') },
    plugins: [surveyPlugin, {
      name: 'river-night-materials',
      setup(plugin) {
        // Workers resolve their own imports independently of the document's import map.
        plugin.onResolve({ filter: /^three$/ }, () => ({ path: '../../three.module.min.js', external: true }));
        plugin.onLoad({ filter: /[\\/]src[\\/]bridge-(pylons|structure)\.js$/ }, async ({ path }) => {
          const names = resolve(path) === resolve(riverSource('bridge-pylons')) ? 'pylon' : 'mainGirder, bridgeSupports';
          return { contents: await readFile(path, 'utf8') + '\nexport { ' + names + ' };', resolveDir: dirname(path) };
        });
        plugin.onLoad({ filter: /[\\/]src[\\/]world\.js$/ }, async ({ path }) => {
          if (resolve(path) !== resolve(riverSource('world'))) return;
          const source = await readFile(path, 'utf8');
          return { contents: source + '\nexport { materials };', resolveDir: dirname(path) };
        });
        plugin.onLoad({ filter: /[\\/]src[\\/]moji-lighting\.js$/ }, async ({ path }) => {
          const source = await readFile(path, 'utf8');
          const ember = 'ember*mojiColors.z';
          if (!source.includes(ember)) throw new Error('磨基山暖色灯场入口有变');
          // In the April 20 river photograph the hottest groves on the crest are
          // near cream. Expose the existing light field, leaving unlit slopes dark.
          const contents = source.replace(ember,
            'mix(ember, vec3(1.,.66,.34), .35*edge*seed)*mojiColors.z*mix(1.8,4.4,edge)');
          return { contents, resolveDir: dirname(path) };
        });
        plugin.onLoad({ filter: /[\\/]src[\\/]vegetation\.js$/ }, async ({ path }) => {
          if (resolve(path) !== resolve(riverSource('vegetation'))) return;
          const source = await readFile(path, 'utf8');
          const signature = 'close,index++,!wandaForecourt);';
          if (!source.includes(signature)) throw new Error('夜航沿街树列入口有变');
          // The first two inward panoramas put three stock avenue trees on the
          // carriageway, its crossing and inside the right-hand corner shop.
          // Suppress whole trees in that surveyed strip, consuming the original
          // random sequence so adjoining stands and the park keep their shape.
          const contents = source.replace(signature,
            'close,index++,!wandaForecourt && !(streetTree >= 1201.32 && streetTree <= 1232.1 && behind >= -21 && behind <= -7));');
          return { contents, resolveDir: dirname(path) };
        });
        plugin.onLoad({ filter: /[\\/]src[\\/](geometry|surfaces)\.js$/ }, async ({ path }) => {
          const source = await readFile(path, 'utf8');
          if (resolve(path) === resolve(riverSource('geometry'))) {
            const canvas = "document.createElement('canvas')";
            if (!source.includes(canvas)) throw new Error('夜航程序贴图入口有变');
            return { contents: source.replace(canvas,
              `typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : ${canvas}`), resolveDir: dirname(path) };
          }
          if (resolve(path) !== resolve(riverSource('surfaces'))) return;
          const load = 'const map = await loader.loadAsync(uri);';
          if (!source.includes(load) || !source.includes('loadSurfaces(onDecoded=()=>{})')) throw new Error('夜航贴图加载入口有变');
          const contents = source.replace('loadSurfaces(onDecoded=()=>{})', 'loadSurfaces(onDecoded=()=>{},decode,baseURL)')
            .replace(load,
              'const map = await (decode ? decode(new URL(uri,baseURL).href) : loader.loadAsync(uri));')
            .replace('loadAsync(skyUrl)', 'loadAsync(baseURL ? new URL(skyUrl,baseURL).href : skyUrl)');
          return { contents, resolveDir: dirname(path) };
        });
        plugin.onLoad({ filter: /[\\/]src[\\/]map\.json$/ }, async ({ path }) => {
          if (resolve(path) !== resolve(night, 'src/map.json')) return;
          const data = await json(path);
          // The georeferenced Erma export owns these overlapping waterfront buildings.
          const ermaFrontages = new Set([1066108994, 1066108995, 1066108999, 1066109000, 1066109001]);
          data.buildings = data.buildings.filter(([, , , id]) => !ermaFrontages.has(id));
          return { contents: JSON.stringify(data), loader: 'json' };
        });
      },
    }],
  });
}

async function characterPack() {
  const source = await readFile(join(night, 'assets/mobility/remy.js'), 'utf8');
  const match = /CampusRemyGLB\s*=\s*["']([a-zA-Z0-9+/=]+)["']/.exec(source);
  if (!match) throw new Error('夜航人物 GLB 格式有变');
  await put('people/remy.glb', Buffer.from(match[1], 'base64'));
  await copy(join(night, 'assets/THREE-LICENSE.txt'), 'THREE-LICENSE.txt');
}

async function vehiclePack() {
  for (const slug of ['city-bike', 'electric-bike', 'sport-sedan']) {
    const source = await readFile(join(night, 'assets/mobility', slug + '.js'), 'utf8');
    const data = /\]\s*=\s*["']([a-zA-Z0-9+/=]+)["']/.exec(source);
    if (!data) throw new Error(`夜航载具格式有变 ${slug}`);
    await put('vehicles/' + slug + '.glb', gunzipSync(Buffer.from(data[1], 'base64')));
  }
}

if (args.includes('--campus-only')) {
  await importCampus(join(workspace, 'ctgu-campus-twin'), assets);
  console.log('已导入三峡大学步行场景');
} else if (args.includes('--street-only')) {
  await streetPack();
  console.log('已导入二马路近景、开街铺面和碰撞');
} else if (args.includes('--river-only')) {
  await riverPack();
  console.log('已导入滨江地形、照明和夷陵长江大桥');
} else if (args.includes('--vehicles-only')) {
  await vehiclePack();
  console.log('已导入夜航的三种载具');
} else {
  await Promise.all([streetPack(), riverPack(), characterPack(), vehiclePack(), importCampus(join(workspace, 'ctgu-campus-twin'), assets)]);
  console.log('已导入二马路、滨江、三峡大学、人物和载具');
}
