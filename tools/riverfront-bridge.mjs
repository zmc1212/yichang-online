import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial,
  Points, PointsMaterial,
} from 'three';
import { bridgePoint, deckHeightAt, staysForTower, towerSpecs } from '@river/bridge-layout';
import { bridgeLightColor } from '@river/bridge-lighting';
import { finishTower } from '@river/bridge-finishes';
import { pylon } from '@river/bridge-pylons';
import { bridgeSupports, mainGirder } from '@river/bridge-structure';
import { batchStatic, box, cylinder, mesh } from '@river/geometry';

// The closest playable bank is over a kilometre away. Keep the surveyed solid
// silhouettes. At this distance a pair of parallel stays resolves as one line.
export function addYilingBridge(city, material, night) {
  const bridge = new Group();
  bridge.name = '夷陵长江大桥 · 岸上远景';
  city.add(bridge);
  const [cx, , cz] = bridgePoint(0, 0, 0);
  const [x, , z] = bridgePoint(1, 0, 0);
  bridge.position.set(cx, 0, cz);
  bridge.rotation.y = Math.atan2(cz - z, x - cx);
  const api = {
    mesh: (...args) => mesh(bridge, ...args),
    box: (w, h, d, x, y, z, m) => box(bridge, m, x, y, z, w, h, d),
    cyl: (r1, r2, h, x, y, z, m, n) => cylinder(bridge, m, x, y, z, r1, r2, h, n),
    material: color => material('桥墩 ' + color, color),
  };
  const girder = ['#696866', '#39749b', '#a4aaa8', '#929891', '#757a77']
    .map(color => material('箱梁 ' + color, color));
  mainGirder(api, girder);
  bridgeSupports(api, girder[2], girder[3], girder[4]);
  const towerPaint = finishTower(material('索塔混凝土', '#d9ddda'), night, { value: 0 }, night);
  const positions = [], colors = [], distances = [], triangles = [];
  const warmWhite = new Color('#f0e8db');
  for (const tower of towerSpecs) {
    pylon(api, tower, towerPaint);
    for (const { head, foot } of staysForTower(tower)) {
      if (foot[2] < 0) continue;
      const dx = head[0] - foot[0], dy = head[1] - foot[1], length = Math.hypot(dx, dy);
      const first = distances.length;
      const tint = bridgeLightColor(foot[0]).lerp(warmWhite, .06);
      for (const point of [foot, head]) {
        const strength = point === foot ? 1.28 : .84;
        for (const offset of [-4, 4]) {
          positions.push(point[0] - dy / length * offset, point[1] + dx / length * offset, 0);
          colors.push(tint.r * strength, tint.g * strength, tint.b * strength);
          distances.push(offset);
        }
      }
      triangles.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
    }
  }
  batchStatic(bridge);
  const fan = new BufferGeometry();
  fan.setAttribute('position', new Float32BufferAttribute(positions, 3));
  fan.setAttribute('color', new Float32BufferAttribute(colors, 3));
  fan.setAttribute('across', new Float32BufferAttribute(distances, 1));
  fan.setIndex(triangles);
  const wire = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, transparent: true, depthWrite: false });
  // Filter in the current target's pixel footprint, including the lower-resolution
  // river reflection. Hardware lines break into dots on touch devices without MSAA.
  wire.forceSinglePass = true;
  wire.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float across; varying float stayOffset;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nstayOffset = across;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float stayOffset;')
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
        float pixel = clamp(fwidth(stayOffset), .12, 5.);
        float coverage = 1. - smoothstep(.12, .30 + .72 * pixel, abs(stayOffset));
        diffuseColor.a *= coverage * min(1., 1.55 / pixel);`);
  };
  const stays = new Mesh(fan, wire);
  stays.name = '三塔成对斜索远景';
  bridge.add(stays);

  const sockets = [];
  for (let station = -1060; station <= 1060; station += 39) {
    for (const side of [-1, 1]) sockets.push(station, deckHeightAt(station, 10.58) + 8.391, side * 8.04);
  }
  const row = new BufferGeometry();
  row.setAttribute('position', new Float32BufferAttribute(sockets, 3));
  const lens = new PointsMaterial({ color: '#ffddaa', size: 1.45, sizeAttenuation: false,
    transparent: true, depthWrite: false });
  bridge.add(new Points(row, lens));
  return value => {
    wire.opacity = .16 + .57 * value;
    lens.opacity = value;
  };
}
