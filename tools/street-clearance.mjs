import { readFile } from 'node:fs/promises';
import { Box3, Matrix4, Object3D, Triangle, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { surfaceHeight } from '../src/world/street-ground.js';
import { treeMatrix } from '../src/world/street-trees.js';

// Keep the original quantisation, transforms and instances. The offline
// collision pass needs only the geometry, so it never fetches a material image.
export async function parseGeometry(raw, loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)) {
  const jsonLength = raw.readUInt32LE(12);
  const model = JSON.parse(raw.toString('utf8', 20, 20 + jsonLength));
  model.materials = (model.materials || []).map(({ name }) => ({ name }));
  delete model.images;
  delete model.textures;
  const description = Buffer.from(JSON.stringify(model));
  const padded = (description.length + 3) & ~3;
  const bin = raw.subarray(20 + jsonLength);
  const data = Buffer.alloc(20 + padded + bin.length, 0x20);
  raw.copy(data, 0, 0, 20);
  data.writeUInt32LE(data.length, 8);
  data.writeUInt32LE(padded, 12);
  description.copy(data, 20);
  bin.copy(data, 20 + padded);
  return loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
}

// The two opening-day crossings always retain their detailed finish.
const crossings = { left: -116, right: -87, top: -35, bottom: -9 };

// Keep 6.25 cm samples at either side of a level change while keeping the
// original walkability mask. Flat back streets can use their surveyed grade.
function packPaving(surface, fine, ground, floors) {
  const span = 64, side = span + 1;
  const across = Math.ceil((fine.columns - 1) / span);
  const down = Math.ceil((fine.rows - 1) / span);
  const scale = fine.step / ground.step;
  const kept = [], parts = [];
  for (let row = 0; row < down; row++) for (let col = 0; col < across; col++) {
    const left = col * span, top = row * span;
    const x = fine.origin[0] + left * fine.step, z = fine.origin[1] + top * fine.step;
    const width = span * fine.step;
    let keep = x <= crossings.right && x + width >= crossings.left && z <= crossings.bottom && z + width >= crossings.top;
    const patch = new Uint16Array(side * side);
    for (let j = 0; j < side && top + j < fine.rows; j++) {
      const start = (top + j) * fine.columns + left, end = start + Math.min(side, fine.columns - left);
      patch.set(surface.subarray(start, end), j * side);
      if (keep) continue;
      for (let i = 0; i < end - start; i++) {
        const cm = surface[start + i];
        if (!cm) continue;
        const survey = surfaceHeight(floors, ground.columns, ground.rows, (left + i) * scale, (top + j) * scale);
        if (survey && Math.abs(cm - survey) > 3) { keep = true; break; }
      }
    }
    if (!keep) continue;
    kept.push(row * across + col);
    parts.push(Buffer.from(patch.buffer));
  }
  return { paving: Buffer.concat(parts), junction: { origin: fine.origin, step: fine.step, span, across,
    tiles: kept, count: kept.length * side * side } };
}

export async function bakeStreetGround(ground, floors, files, stands) {
  const { origin: [ox, oz], columns, rows, step } = ground;
  const bits = new Uint32Array(floors.length);
  const subdivide = 4;
  const fine = { origin: ground.origin, step: step / subdivide,
    columns: (columns - 1) * subdivide + 1, rows: (rows - 1) * subdivide + 1 };
  const surface = new Uint16Array(fine.columns * fine.rows);
  let lowest = Infinity, highest = -Infinity;
  for (const cm of floors) {
    if (!cm) continue;
    lowest = Math.min(lowest, cm / 100 - 100);
    highest = Math.max(highest, cm / 100 - 100);
  }
  function tracePaving(a, b, c) {
    if (Math.min(a.y, b.y, c.y) > highest + .24 || Math.max(a.y, b.y, c.y) < lowest - .24) return;
    const [x0, z0] = fine.origin, ds = fine.step;
    const left = Math.max(0, Math.ceil((Math.min(a.x, b.x, c.x) - x0) / ds));
    const right = Math.min(fine.columns - 1, Math.floor((Math.max(a.x, b.x, c.x) - x0) / ds));
    const top = Math.max(0, Math.ceil((Math.min(a.z, b.z, c.z) - z0) / ds));
    const bottom = Math.min(fine.rows - 1, Math.floor((Math.max(a.z, b.z, c.z) - z0) / ds));
    if (left > right || top > bottom) return;
    const dx = b.x - a.x, dz = b.z - a.z, ex = c.x - a.x, ez = c.z - a.z;
    const dy = b.y - a.y, ey = c.y - a.y, det = dx * ez - dz * ex;
    // Several modelled kerbs have a short bevel around 57 degrees. Include its
    // upper surface within the player's step height; vertical walls stay solid.
    if (Math.abs(det) < 1e-8 || Math.hypot(dy * ez - dz * ey, dx * ey - dy * ex) > Math.abs(det) * 2) return;
    for (let j = top; j <= bottom; j++) {
      const z = z0 + j * ds, row = Math.round((z - oz) / step);
      for (let i = left; i <= right; i++) {
        const x = x0 + i * ds;
        const u = ((x - a.x) * ez - (z - a.z) * ex) / det;
        const v = (dx * (z - a.z) - dz * (x - a.x)) / det;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const height = Math.round((a.y + u * dy + v * ey + 100) * 100);
        const base = floors[row * columns + Math.round((x - ox) / step)];
        const at = j * fine.columns + i;
        if (base && Math.abs(height - base) <= 23) surface[at] = Math.max(surface[at], height);
      }
    }
  }
  // Each bit is one 25 cm slice above the surveyed support height.
  const half = step / 2;
  const box = new Box3(), triangle = new Triangle();
  function raster(a, b, c) {
    const ix0 = Math.max(0, Math.ceil((Math.min(a.x, b.x, c.x) - ox - half) / step));
    const ix1 = Math.min(columns - 1, Math.floor((Math.max(a.x, b.x, c.x) - ox + half) / step));
    const iz0 = Math.max(0, Math.ceil((Math.min(a.z, b.z, c.z) - oz - half) / step));
    const iz1 = Math.min(rows - 1, Math.floor((Math.max(a.z, b.z, c.z) - oz + half) / step));
    const low = Math.min(a.y, b.y, c.y), high = Math.max(a.y, b.y, c.y);
    triangle.set(a, b, c);
    for (let iz = iz0; iz <= iz1; iz++) {
      const z = oz + iz * step;
      for (let ix = ix0; ix <= ix1; ix++) {
        const slot = iz * columns + ix;
        if (!floors[slot]) continue;
        const groundY = floors[slot] / 100 - 100;
        // Kerbs and paving are already represented by the support map.
        if (high < groundY + .30 || low >= groundY + 32 * step) continue;
        const first = Math.max(1, Math.floor((low - groundY) / step));
        const last = Math.min(31, Math.floor((high - groundY) / step));
        const x = ox + ix * step;
        box.min.set(x - half, groundY + first * step, z - half);
        box.max.set(x + half, groundY + (last + 1) * step, z + half);
        if (!box.intersectsTriangle(triangle)) continue;
        for (let layer = first; layer <= last; layer++) {
          if (bits[slot] & (1 << layer)) continue;
          box.min.y = Math.max(groundY + .30, groundY + layer * step);
          box.max.y = groundY + (layer + 1) * step;
          if (box.intersectsTriangle(triangle)) bits[slot] |= 1 << layer;
        }
      }
    }
  }
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const instance = new Matrix4(), transform = new Matrix4();
  function bake(scene, samplePaving = true) {
    scene.updateMatrixWorld(true);
    scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      // The individual petal folds decorate the solid flower cascade.
      if (mesh.material.name === 'Manyi close petal folds') return;
      const { index, attributes: { position } } = mesh.geometry;
      const vertices = Array.from({ length: position.count }, () => new Vector3());
      for (let n = 0; n < (mesh.isInstancedMesh ? mesh.count : 1); n++) {
        transform.copy(mesh.matrixWorld);
        if (mesh.isInstancedMesh) {
          mesh.getMatrixAt(n, instance);
          transform.multiply(instance);
        }
        vertices.forEach((v, i) => v.fromBufferAttribute(position, i).applyMatrix4(transform));
        for (let i = 0; i < (index?.count ?? vertices.length); i += 3) {
          const a = vertices[index ? index.getX(i) : i];
          const b = vertices[index ? index.getX(i + 1) : i + 1];
          const c = vertices[index ? index.getX(i + 2) : i + 2];
          raster(a, b, c);
          if (samplePaving) tracePaving(a, b, c);
        }
      }
    });
  }
  for (const file of files) bake((await parseGeometry(await readFile(file), loader)).scene);
  const placement = new Object3D();
  for (const [file, trees] of stands) {
    const tree = (await parseGeometry(await readFile(file), loader)).scene;
    tree.matrixAutoUpdate = false;
    for (const row of trees) {
      tree.matrix.copy(treeMatrix(placement, row));
      bake(tree, false);
    }
  }
  return { clearance: Buffer.from(bits.buffer), ...packPaving(surface, fine, ground, floors) };
}
