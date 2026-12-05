import { Matrix3, Vector3 } from 'three';
import { parseGeometry } from '../street-clearance.mjs';
import { packGlb } from './glb.mjs';

// Generic brows, surface-mounted AC boxes and rails that intersect the
// photographed glazing. Keep the backing walls and all fittings outside it.
const retail = [
  [[-194.25, 44.74], [-175.96, 25.60], [[0.30, 13.57], [13.84, 19.49], [20.37, 25.81]], 2.65],
  [[-173.65, 22.38], [-157.79, 6.27], [[3.60, 22.50]], 3.40],
  [[-136.66, 21.64], [-160.42, 47.25], [[20.78, 34.96]], 3.34],
  [[-162.69, 49.37], [-175.36, 62.80], [[0.15, 18.48]], 3.17],
  [[-175.36, 62.80], [-146.16, 90.14], [[0, 3.55]], 2.55],
].map(([[x,z], b, bays, head]) => {
  const len = Math.hypot(b[0] - x, b[1] - z);
  return {x, z, dx: (b[0] - x) / len, dz: (b[1] - z) / len, bays, head};
});
const fittings = new Set(['Fine aggregate', 'iron', 'metal', 'matte', 'wood-paint', 'masonry', 'brick-17']);
function oldFitting(p) {
  if (p.x > -136 || p.x < -199 || p.z < 5 || p.z > 69 || p.y < -1.55 || p.y > 3.4) return;
  for (const f of retail) {
    const x = p.x - f.x, z = p.z - f.z;
    const depth = -x * f.dz + z * f.dx, u = x * f.dx + z * f.dz;
    if (p.y > f.head || depth < -0.38 || depth > 1.15) continue;
    const bay = f.bays.find(([a,b]) => u >= a && u <= b);
    if (bay) return {bay, protrudes: depth > 0.027};
  }
}

// The source hip roof is rectangular over a chamfered corner. Clip only
// the offending eave to the actual return. Preserve normals and both atlas
// coordinates on the newly cut edges, including the low-detail fallback.
function clippedRoof(mesh, ids, attributes) {
  const keys = {POSITION: 'position', NORMAL: 'normal', TEXCOORD_0: 'uv', TEXCOORD_1: 'uv1', COLOR_0: 'color', TANGENT: 'tangent'};
  const corners = ids.map(id => {
    const p = new Vector3().fromBufferAttribute(mesh.geometry.attributes.position, id).applyMatrix4(mesh.matrixWorld);
    const row = {};
    for (const semantic of Object.keys(attributes)) {
      const attr = mesh.geometry.attributes[keys[semantic]];
      if (!attr) throw new Error('江口屋面属性需要复核 ' + semantic);
      row[semantic] = Array.from({length: attr.itemSize}, (_, axis) => attr.getComponent(id, axis));
    }
    return {h: ((p.x + 208.73) * 2.22 + (p.z - 46.96) * 14.48) / Math.hypot(2.22, 14.48) - 0.19, row};
  });
  const inside = [], cut = [];
  for (let i = 0; i < 3; i++) {
    const a = corners[i], b = corners[(i + 1) % 3];
    if (a.h <= 0) inside.push(a.row);
    if ((a.h <= 0) === (b.h <= 0)) continue;
    const t = a.h / (a.h - b.h);
    const corner = Object.fromEntries(Object.entries(a.row).map(([k, v]) => [k, v.map((n,j) => n + t * (b.row[k][j] - n))]));
    inside.push(corner);
    cut.push(corner);
  }
  for (const row of inside) {
    for (const key of ['NORMAL', 'TANGENT']) {
      const axis = row[key];
      if (!axis) continue;
      const length = Math.hypot(axis[0], axis[1], axis[2]);
      for (let i = 0; i < 3; i++) axis[i] /= length;
    }
  }
  const triangles = inside.flatMap((v, i) => i > 1 ? [inside[0], inside[i-1], v] : []);
  if (cut.length === 2) {
    // Close the cut down to the original wall plate, including its short
    // soffit. Simply cutting the overhang leaves daylight under the hip.
    const outward = new Vector3(2.22, 0, 14.48).normalize();
    const toLocal = mesh.matrixWorld.clone().invert();
    const normalToLocal = new Matrix3().setFromMatrix4(mesh.matrixWorld).transpose();
    const world = row => new Vector3(...row.POSITION).applyMatrix4(mesh.matrixWorld);
    const bottom = (row, inset) => {
      const v = world(row).addScaledVector(outward, -inset);
      v.y = 9.65;
      return {...row, POSITION: v.applyMatrix4(toLocal).toArray()};
    };
    const quad = (rows, facing) => {
      const normal = facing.clone().applyMatrix3(normalToLocal).normalize().toArray();
      for (const ids of [[0,1,2], [0,2,3]]) {
        const [a,b,c] = ids.map(i => world(rows[i]));
        const face = b.sub(a).cross(c.sub(a));
        if (face.lengthSq() < 1e-12) continue;
        if (face.dot(facing) < 0) ids.reverse();
        for (const i of ids) triangles.push({...rows[i], NORMAL: normal});
      }
    };
    const [a,b] = cut, lowA = bottom(a, 0), lowB = bottom(b, 0);
    quad([a,b,lowB,lowA], outward);
    quad([lowA,lowB,bottom(b,0.24),bottom(a,0.24)], new Vector3(0,-1,0));
  }
  return triangles;
}

// Mask only the overlapping triangles, retaining the original quantised mesh
// streams and every other fitting in the block.
export async function trimShopOverlaps(raw) {
  const { scene, parser } = await parseGeometry(raw);
  const length = raw.readUInt32LE(12);
  const model = JSON.parse(raw.toString('utf8', 20, 20 + length));
  const chunks = [raw.subarray(28 + length)];
  const replacements = new Map();
  const cutFaces = new Map();
  scene.updateMatrixWorld(true);
  const p = new Vector3();
  scene.traverse((mesh) => {
    if (!mesh.isMesh || mesh.isInstancedMesh) return;
    const assoc = parser.associations.get(mesh);
    const primitive = model.meshes[assoc.meshes].primitives[assoc.primitives];
    const {
      index,
      attributes: { position },
    } = mesh.geometry;
    const candidates = new Map(), decor = new Map(), roofCorner = new Set();
    const coverFinish = ['iron', 'Fine aggregate'].includes(mesh.material.name);
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      if (Math.abs(p.y - 9.67) < 0.065 && Math.hypot(p.x + 202.28, p.z - 53.475) < 0.18) roofCorner.add(i);
      if (fittings.has(mesh.material.name)) {
        const fitting = oldFitting(p);
        if (fitting) decor.set(i, fitting);
      }
      // The source district's pavement_details() scattered generic covers.
      // This one shows as half a disc through the sloping surveyed forecourt.
      if (coverFinish && p.y > 2.90 && p.y < 2.98 && Math.hypot(p.x + 117.841, p.z + 17.332) < 0.46) {
        candidates.set(i, true);
        continue;
      }
      const x = p.x + 123.31,
        z = p.z + 27.67;
      const u = x * 0.701044 - z * 0.713118,
        depth = x * 0.713118 + z * 0.701044;
      if (u >= -17.76 && u <= -2.81 && p.y > 4.45 && p.y < 5.69 && depth >= -0.15 && depth < 1.08) {
        // Old individual concrete brows protrude below the shared shop soffit.
        candidates.set(i, depth > 0.54);
      }
    }
    if (!candidates.size && !decor.size && !roofCorner.size) return;
    for (let i = 0; i < index.count; i += 3) {
      const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (ids.some(id => roofCorner.has(id))) {
        if (!cutFaces.has(primitive)) cutFaces.set(primitive, {mesh: assoc.meshes, rows: []});
        cutFaces.get(primitive).rows.push(...clippedRoof(mesh, ids, primitive.attributes));
      } else {
        const bay = decor.get(ids[0])?.bay;
        const overlap = bay && ids.every(id => decor.get(id)?.bay === bay) && ids.some(id => decor.get(id).protrudes);
        if (!overlap && !(ids.every(id => candidates.has(id)) && ids.some(id => candidates.get(id)))) continue;
      }
      let patch = replacements.get(primitive.indices);
      if (!patch) replacements.set(primitive.indices, (patch = new Map()));
      patch.set(i + 1, ids[0]);
      patch.set(i + 2, ids[0]);
    }
  });
  if (!replacements.size) return raw;
  function append(typed) {
    const bytes = Buffer.from(typed.buffer);
    const buffer = model.buffers[0];
    const index =
      model.bufferViews.push({ buffer: 0, byteOffset: buffer.byteLength, byteLength: bytes.length }) - 1;
    const padding = (4 - (bytes.length % 4)) % 4;
    chunks.push(bytes, Buffer.alloc(padding));
    buffer.byteLength += bytes.length + padding;
    return index;
  }
  for (const [id, patch] of replacements) {
    const accessor = model.accessors[id];
    if (accessor.sparse) throw new Error('店面源索引已有稀疏修改，需要复核');
    const rows = [...patch].sort((a, b) => a[0] - b[0]);
    const IndexType = accessor.count > 65535 ? Uint32Array : Uint16Array;
    const ValueType = accessor.componentType === 5125 ? Uint32Array : Uint16Array;
    accessor.sparse = {
      count: rows.length,
      indices: {
        componentType: IndexType === Uint32Array ? 5125 : 5123,
        bufferView: append(IndexType.from(rows, (row) => row[0])),
      },
      values: { bufferView: append(ValueType.from(rows, (row) => row[1])) },
    };
  }
  for (const [primitive, {mesh, rows}] of cutFaces) {
    if (!rows.length) continue;
    const attributes = {};
    for (const key of Object.keys(primitive.attributes)) {
      const coords = rows.map(row => row[key]), n = coords[0].length;
      const acc = {bufferView: append(Float32Array.from(coords.flat())), componentType: 5126,
        count: rows.length, type: ['SCALAR', 'VEC2', 'VEC3', 'VEC4'][n - 1]};
      if (key === 'POSITION') {
        acc.min = coords[0].map((_, j) => Math.min(...coords.map(p => p[j])));
        acc.max = coords[0].map((_, j) => Math.max(...coords.map(p => p[j])));
      }
      attributes[key] = model.accessors.push(acc) - 1;
    }
    model.meshes[mesh].primitives.push({attributes, material: primitive.material});
  }
  return packGlb(model, Buffer.concat(chunks));
}
