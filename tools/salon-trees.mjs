import { PerspectiveCamera, Raycaster, Vector3 } from 'three';

// Root openings in district/references/nearby-aerial.jpg (1920 × 1080).
// The street video at 00:43.56 identifies the same row in front of the salon.
// Crown spreads follow the visible silhouettes. Branches use the district tree.
const stems = [
  { old: [-133.0206, -11.9331], pixel: [1595, 865], spread: 2.01, rise: 1.94, lean: [.30, -.15] },
  { old: [-143.0574, -1.7472], pixel: [1630, 820], spread: 2.08, rise: 1.94, lean: [.30, -.05] },
  { old: [-150.1632, 5.29], pixel: [1649, 776], spread: 2.03, rise: 1.94, lean: [.30, -.20] },
];

// The upstream walk grid blocks a trunk centre and its four neighbours.
// Restore it only when the surrounding two-cell ring confirms that isolated
// signature. Wall and doorway cells retain their source mask.
export function oldTrunkCells(meta, width, open) {
  const cells = new Set();
  for (const { old } of stems) {
    const [col, row] = old.map((v, i) => Math.round((v - meta.origin[i]) / meta.step));
    const footprint = [];
    let isolated = true;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const trunk = Math.abs(i) + Math.abs(j) <= 1;
      const expectedOpen = !trunk;
      if (open(col + i, row + j) !== expectedOpen) isolated = false;
      if (trunk) footprint.push((row + j) * width + col + i);
    }
    if (isolated) for (const index of footprint) cells.add(index);
  }
  return cells;
}

export function registerSalonTrees(trees, pose, ground, floors) {
  const lens = new PerspectiveCamera(pose.fov, pose.aspect, .05, 1500);
  lens.position.fromArray(pose.eye);
  lens.up.fromArray(pose.up);
  lens.lookAt(new Vector3(...pose.target));
  lens.setViewOffset(pose.aspect, 1, pose.shift[0] * pose.aspect, -pose.shift[1] * pose.aspect, pose.aspect, 1);
  lens.updateMatrixWorld();
  const caster = new Raycaster(), p = new Vector3();
  return stems.map(({ old, pixel, spread, rise, lean }) => {
    const index = trees.findIndex(t => Math.hypot(t[3] - old[0], t[5] - old[1]) < .04);
    if (index < 0) throw new Error('美发店原树位有变，须复核航拍');
    const tree = trees[index];
    caster.setFromCamera({ x: pixel[0] / 960 - 1, y: 1 - pixel[1] / 540 }, lens);
    let y = tree[4];
    for (let i = 0; i < 8; i++) {
      caster.ray.at((y - lens.position.y) / caster.ray.direction.y, p);
      const col = Math.round((p.x - ground.origin[0]) / ground.step);
      const row = Math.round((p.z - ground.origin[1]) / ground.step);
      const cm = floors[row * ground.columns + col];
      if (!cm) throw new Error('航拍树根缺少人行道支撑 ' + pixel);
      y = cm / 100 - 100;
    }
    const registered = [Math.floor(p.x / 130), Math.floor(p.z / 130), 'salon',
      +p.x.toFixed(3), y, +p.z.toFixed(3), tree[6], spread, rise, spread, ...lean];
    trees[index] = registered;
    return registered;
  });
}
