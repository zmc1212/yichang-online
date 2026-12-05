import { Group, Mesh, Vector3 } from 'three';
import { buildCity, walkGround } from '@river/city';
import { walkZ } from '@river/walk-layout';
import { batchStatic, grid, group } from '@river/geometry';
import { granitePanel, granitePost } from '@river/pavilion-landscape';
import { railStart, railEnd, railZ, railSections, walkWidth, pavingLevel, lampStations } from '../src/world/bank-crossing.js';
import { passageMesh } from '../src/world/passage-mesh.js';
import { materials } from '@river/world';
import { addYilingBridge } from './riverfront-bridge.mjs';
export { loadSurfaces } from '@river/surfaces';

export const clippedGround = new Set(['沿江大道沥青', '滨江广场', '沿江公园地被', '二马路老城石板路', '沿江大道过街白线']);

function buildBankWalk(city, mat, night) {
  const bank = group(city, '二马路下游堤顶步道');
  const stone = mat('二马路临江石栏', '#bfbab0', { surface: 'concrete', roughness: .87 });
  const paving = mat('二马路滨江绿道条石', '#a5a3a0', { surface: 'concrete', roughness: .86 });
  const line = mat('二马路滨江绿道浅石边', '#c6c1b6', { surface: 'concrete', roughness: .88 });
  const stair = mat('二马路下江阶面', '#c3bfb4', { surface:'concrete', roughness:.92, vertexColors:true });
  // Use the same lens positions as the inherited landward lamps. Bake the
  // illumination into the surfaces so the bank lamps cost no shadow passes.
  const spots = lampStations.map(x => {
    const z = walkZ(x) - 6.02 + 1.03;
    return 'vec3(' + [x, walkGround(x,z-1.03)+3.747, z].map(v => v.toFixed(3)).join(',') + ')';
  });
  const lit = new Set([stone, paving, line, stair]);
  const adjacent = new Set(['滨江绿道灰花岗岩', '绿道浅石分隔条', '滨江绿道暗砖红铺面', '滨江广场']);
  city.traverse(node => { if (adjacent.has(node.material?.name)) lit.add(node.material); });
  for (const surface of lit) {
    const previous = surface.onBeforeCompile.bind(surface);
    surface.customProgramCacheKey = () => surface === paving ? 'erma-bank-slabs' : surface === stair ? 'erma-bank-stair' : 'erma-bank-light';
    surface.onBeforeCompile = shader => {
      previous(shader);
      if (surface === paving) {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 pavementMetres;')
          .replace('#include <uv_vertex>', '#include <uv_vertex>\npavementMetres = uv / vec2(.44,.49);');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec2 pavementMetres;')
          .replace('#include <color_fragment>', `#include <color_fragment>
            vec2 tile = pavementMetres / vec2(.64,.32);
            tile.x += .5*mod(floor(tile.y),2.);
            vec2 edge = min(fract(tile),1.-fract(tile))*vec2(.64,.32);
            float joint = min(edge.x,edge.y);
            float aa = max(.0008,fwidth(pavementMetres.x)+fwidth(pavementMetres.y));
            float face = smoothstep(.002-aa*.45,.004+aa*.45,joint);
            float mineral = fract(sin(dot(floor(tile),vec2(11.93,56.13)))*2746.53);
            diffuseColor.rgb *= mix(.55,.94+.09*mineral,face);`);
      }
      shader.uniforms.bankNight = night;
      shader.vertexShader = shader.vertexShader.replace('#include <common>',
        '#include <common>\nvarying vec3 bankPosition;').replace('#include <project_vertex>',
        '#include <project_vertex>\nbankPosition = (modelMatrix * vec4(transformed,1.)).xyz;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
        `#include <common>
        varying vec3 bankPosition;
        uniform float bankNight;
        float bankLamp(vec3 lamp) {
          vec3 beam = bankPosition - lamp;
          vec3 aim = normalize(vec3(0.,-3.75,4.3));
          float cone = smoothstep(.32,.97,dot(normalize(beam),aim));
          return cone * 41. / (12.+dot(beam,beam));
        }`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          ${surface === stair ? 'totalEmissiveRadiance += bankNight * diffuseColor.rgb * vec3(.21,.23,.26);' : ''}
          if (bankPosition.x > 1250. && bankPosition.x < 1485.)
            totalEmissiveRadiance += bankNight * diffuseColor.rgb * vec3(1.,.76,.50) * (${spots.map(p => 'bankLamp('+p+')').join('+')});`);
    };
  }
  const level = (x,z) => pavingLevel(walkGround(x,z));
  for (const [near, far, surface] of [[0,.20,line],[.20,walkWidth,paving]]) {
    grid(bank, surface, 110, 6, (u,v) => {
      const x = railStart + (railEnd - railStart)*u, z = railZ(x) - near - (far-near)*v;
      return [x,level(x,z),z];
    }, { texture: ([x,,z]) => [x*.44,(z-railZ(x))*.49] });
  }
  bank.add(new Mesh(passageMesh(x => level(x,railZ(x))), stair));
  for (const posts of railSections) for (const [i,x] of posts.entries()) {
    const z = railZ(x);
    granitePost(bank, stone, x, level(x,z), z);
    if (i === posts.length-1) break;
    const end = posts[i+1];
    granitePanel(bank,stone,[x,z],[end,railZ(end)],level(x,z));
  }
  batchStatic(bank, 40);
}

export async function buildRiverfrontCity(maps, checkpoint = () => {}) {
  const city = new Group();
  city.name = '长江夜航原站场景';
  const roadNight = { value: 0 }, noEffect = { value: 0 };
  const mat = materials(maps);
  const original = await buildCity(city, mat, maps, checkpoint, roadNight, noEffect);
  buildBankWalk(city, mat, roadNight);
  const setBridgeLighting = addYilingBridge(city, mat, roadNight);
  const ridgeColor = new Vector3(0, 0, 1);
  if (!city.getObjectByName('滨江公园防洪岸线和沿江大道')) throw new Error('夜航原站缺少滨江防洪岸线');
  original.setShoreView(true, 0);
  const position = new Vector3();
  city.updateMatrixWorld(true);
  city.traverse(node => {
    node.matrixAutoUpdate = false;
    node.matrixWorldAutoUpdate = false;
    if (!node.isLight) return;
    const x = position.setFromMatrixPosition(node.matrixWorld).x;
    if (x < 1160 || x > 1310) node.visible = false;
    node.castShadow = false;
  });
  return {
    city, sky: maps.sky,
    setLighting(time, night) {
      roadNight.value = night;
      setBridgeLighting(night);
      original.breeze.value = time;
      original.setDusk(1 - night, time, ridgeColor, false);
    },
  };
}
