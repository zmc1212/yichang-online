import { Group, InstancedMesh, Matrix4, Object3D } from 'three';

export function treeMatrix(placement, [, , , x, y, z, yaw, sx, sy, sz, leanX = 0, leanZ = 0]) {
  placement.position.set(x, y, z);
  placement.rotation.y = yaw;
  placement.scale.set(sx, sy, sz);
  placement.updateMatrix();
  placement.matrix.elements[4] = leanX * sy;
  placement.matrix.elements[6] = leanZ * sy;
  return placement.matrix;
}

export function createStreetTrees(region, root, load, prepare) {
  const stands = Object.entries(region.treeModels).map(([type, file]) => ({
    rows: region.trees.filter(row => String(row[2]) === type),
    mid: { file }, full: region.nearTreeModels?.[type] && { file: region.nearTreeModels[type] }, near: false,
  }));
  const placement = new Object3D(), matrix = new Matrix4();
  const templates = new Map();
  let started = false;
  function show(stand) {
    const fine = stand.full?.group;
    if (fine) fine.visible = stand.near || !stand.mid.group;
    if (stand.mid.group) stand.mid.group.visible = !fine?.visible;
  }
  function request(stand, layer, warm) {
    if (layer.group || layer.pending || performance.now() < (layer.retryAt || 0)) return layer.pending;
    if (!templates.has(layer.file)) {
      templates.set(layer.file, load('blocks/' + layer.file).catch(error => {
        templates.delete(layer.file);
        throw error;
      }));
    }
    layer.pending = templates.get(layer.file).then(async model => {
      const group = new Group();
      group.name = '街树 ' + layer.file;
      model.updateMatrixWorld(true);
      model.traverse(mesh => {
        if (!mesh.isMesh) return;
        const copies = new InstancedMesh(mesh.geometry, mesh.material, stand.rows.length);
        stand.rows.forEach((row, i) => copies.setMatrixAt(i, matrix.multiplyMatrices(treeMatrix(placement, row), mesh.matrixWorld)));
        copies.computeBoundingSphere();
        group.add(copies);
      });
      if (warm) await prepare(group);
      layer.group = group;
      show(stand);
      root.add(group);
    }).catch(error => {
      layer.retryAt = performance.now() + 3000;
      console.warn('街树稍后重试', layer.file, error);
    }).finally(() => { layer.pending = null; });
    return layer.pending;
  }
  return {
    async start() {
      started = true;
      await Promise.all(stands.map(stand => request(stand, stand.mid, false)));
    },
    update(x, z) {
      if (!started) return;
      for (const stand of stands) {
        void request(stand, stand.mid, true);
        if (!stand.full) continue;
        stand.near = stand.rows.some(row => Math.hypot(row[3] - x, row[5] - z) < (stand.near ? 54 : 42));
        if (stand.near) void request(stand, stand.full, true);
        show(stand);
      }
    },
    ready: () => stands.every(stand => stand.mid.group && (!stand.near || stand.full.group)),
  };
}
