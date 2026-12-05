// Facade metres start at the mapped party walls. Match the order of openings
// in adjoining reverse street panoramas, with the avenue corner and the
// covered passage as fixed ends. The 2018 signs are deliberately unlettered.
const galleryEdge = [[-136.66, 21.64], [-160.42, 47.25]];
const cornerEdge = [[-162.69, 49.37], [-175.36, 62.80]];

function windowBay(f, a, b, base, top, { door = false, sill = 0.14, divisions = [], transom, frame = 'Dark joinery' } = {}) {
  const pane = door ? 0.045 : 0.105, face = 0.36, bottom = base + sill;
  const reveal = 'Recess lining';
  f.box(reveal, a - 0.10, a, -0.05, face, base - 0.06, top + 0.10);
  f.box(reveal, b, b + 0.10, -0.05, face, base - 0.06, top + 0.10);
  f.box(reveal, a, b, -0.05, face, top, top + 0.10);
  f.box(sill > 0.45 ? 'Corner plinth' : 'Entrance stone', a, b, -0.08, face, base - 0.13, bottom);
  if (sill > 0.45) f.box('Service sill', a - 0.025, b + 0.025, -0.04, face + 0.045, bottom - 0.055, bottom);
  f.box(door ? 'River entry glass' : 'River display glass', a, b, -0.08, pane, bottom, top);
  for (const u of [a + 0.035, ...divisions, b - 0.035]) {
    f.box(frame, u - 0.025, u + 0.025, pane - 0.01, pane + 0.047, bottom, top);
  }
  for (const y of [bottom + 0.035, ...(transom ? [transom] : []), top - 0.035]) {
    f.box(frame, a + 0.022, b - 0.022, pane - 0.012, pane + 0.052, y - 0.026, y + 0.026);
  }
}

function shutter(f, a, b, base, head) {
  f.box('Recess lining', a - 0.11, a + 0.025, -0.06, 0.32, base - 0.08, head + 0.12);
  f.box('Recess lining', b - 0.025, b + 0.11, -0.06, 0.32, base - 0.08, head + 0.12);
  f.box('Shop jamb', a, b, -0.06, 0.30, head - 0.04, head + 0.12);
  f.box('Ivory shutter', a, b, -0.04, 0.11, base - 0.05, head);
  for (let y = base + 0.08; y < head - 0.07; y += 0.105) {
    f.section('Shutter seams', a + 0.028, b - 0.028, [[0.108, y - 0.012], [0.127, y], [0.108, y + 0.014]]);
  }
}

// Join the two exterior offsets exactly at a mapped, non-square street corner.
function mitre(left, right, material, depth, lo, hi) {
  const u = left.length, dot = left.dx * right.dx + left.dz * right.dz;
  const turn = left.dx * right.dz - left.dz * right.dx;
  left.slab(material, [[u, 0], [u, depth], [u - depth * turn / (1 + dot), depth],
    [u - depth * turn, depth * dot]], lo, hi);
}

export function riverMouth(front, grade) {
  // Grade comes from the mapped public pavement. Bays on this slope have
  // separate, horizontal thresholds; a single elevation would bury the last one.
  const floor = (f, u) => grade(f.point(u, 2.25, 0));
  const left = front('江口进街左侧转角及相邻门面', [-194.25, 44.74], [-175.96, 25.60]);
  const wing = front('沿江大道转角门廊侧面', [-208.73, 46.96], [-194.25, 44.74]);
  const canopy = floor(left, 3.0) + 3.58;
  for (const [f, a, b] of [[wing, wing.length - 4.5, wing.length], [left, 0, 7.58]]) {
    f.box('Bronze joinery', a, b, -0.08, 1.30, canopy - 0.43, canopy);
    f.box('Shop soffit', a, b, -0.08, 1.31, canopy - 0.49, canopy - 0.43);
    f.box('Metal drip', a, b, 1.29, 1.34, canopy - 0.07, canopy);
  }
  mitre(wing, left, 'Bronze joinery', 1.30, canopy - 0.43, canopy);
  mitre(wing, left, 'Shop soffit', 1.31, canopy - 0.49, canopy - 0.43);
  mitre(wing, left, 'Metal drip', 1.34, canopy - 0.07, canopy);
  const landing = floor(left, 0.65);
  left.box('Entrance stone', 0.48, 3.58, -0.06, 1.30, landing - 0.14, landing + 0.095);
  left.box('Entrance stone', 0.48, 3.58, -0.06, 0.92, landing + 0.09, landing + 0.205);
  windowBay(left, 0.65, 3.48, landing, canopy - 0.49, { door: true, sill: 0.205, divisions: [2.08] });
  windowBay(wing, wing.length - 3.95, wing.length - 0.43, landing, canopy - 0.49, { sill: 0.52 });
  windowBay(left, 4.03, 7.49, floor(left, 4.1), canopy - 0.50, { sill: 0.57 });
  windowBay(left, 8.04, 13.39, floor(left, 8.2), 2.38, { sill: 0.55, divisions: [10.76] });
  // In reference/avenue-left.jpg, x=224..316 is the dark entrance. The
  // jamb after x=363 and the next transom belong to a separate frontage.
  windowBay(left, 14.07, 19.21, floor(left, 14.2), 2.38, { door: true, divisions: [14.91, 17.98] });
  windowBay(left, 20.66, 22.13, floor(left, 20.7), 2.50, { door: true, transom: 2.01 });
  windowBay(left, 22.25, 25.45, floor(left, 22.3), 2.50,
    { sill: 0.52, divisions: [24.19], transom: 2.01, frame: 'Window aluminium' });
  for (const [a, b] of [[13.83, 19.46], [20.37, 25.79]]) {
    left.box('Shop jamb', a, b, -0.05, 0.43, 2.63, 3.13);
    left.box('Metal drip', a, b, 0.39, 0.48, 2.60, 2.66);
  }

  const clinic = front('正德一侧连续檐口与入口', [-173.65, 22.38], [-157.79, 6.27]);
  clinic.box('Gallery limestone', 0.04, clinic.length - 0.04, -0.035, 1.05, 3.44, 3.72);
  clinic.box('Shop soffit', 0.04, clinic.length - 0.04, -0.035, 1.06, 3.39, 3.44);
  clinic.box('Metal drip', 0.025, clinic.length - 0.025, 1.026, 1.083, 3.68, 3.74);
  for (const [a, b] of [[3.67, 7.17], [12.38, 15.77], [18.29, 20.34]]) {
    clinic.box('Gallery limestone', a, b, -0.10, 0.182, floor(clinic, a) - 0.14, 3.35);
  }
  windowBay(clinic, 7.40, 12.04, floor(clinic, 7.5), 2.87, { sill: 0.82, divisions: [10.76] });
  const lowWindowBase = floor(clinic, 16.1), lowSill = lowWindowBase + 0.86;
  windowBay(clinic, 16.07, 18.03, lowWindowBase, 2.88, { sill: 0.86, frame: 'Window aluminium' });
  // The narrow window is between two masonry piers in both 26122419 and
  // 26110539. Bring its pale surround to the face of the reveal.
  clinic.box('Gallery limestone', 16.01, 16.16, 0.10, 0.39, lowSill, 2.94);
  clinic.box('Gallery limestone', 17.94, 18.09, 0.10, 0.39, lowSill, 2.94);
  clinic.box('Gallery limestone', 16.16, 17.94, 0.10, 0.39, 2.82, 2.94);
  clinic.box('Gallery limestone', 16.01, 18.09, -0.06, 0.34, 2.92, 3.40);

  // The two treads and left reveal are visible from both sides of the alley
  // mouth. Stop at the mapped wall end where the old photo and map diverge.
  const entry = floor(clinic, 20.8), jamb = 20.68, endOfEntry = clinic.length - 0.12;
  clinic.box('Entrance stone', jamb - 0.13, endOfEntry, -0.06, 1.13, entry - 0.23, entry + 0.105);
  clinic.box('Entrance stone', jamb - 0.13, endOfEntry, -0.06, 0.76, entry + 0.105, entry + 0.22);
  windowBay(clinic, jamb, endOfEntry, entry, 3.05,
    { door: true, sill: 0.22, divisions: [21.31], transom: 2.69, frame: 'Window aluminium' });
  clinic.box('Gallery limestone', jamb - 0.09, jamb + 0.06, 0.12, 0.39, entry + 0.22, 3.12);
  clinic.box('Gallery limestone', jamb - 0.09, endOfEntry, -0.06, 0.34, 3.15, 3.40);

  const gallery = front('白楼底层近江端', ...galleryEdge);
  // The blue/green shop signs in the 2018 exposure predate the restoration.
  // Their piers, differing widths and sheltered threshold register to the portal.
  windowBay(gallery, 21.05, 23.55, floor(gallery, 23.45), 3.21, { sill: 0.62 });
  windowBay(gallery, 24.16, 26.64, floor(gallery, 26.5), 3.18, { door: true, divisions: [25.38] });
  shutter(gallery, 27.18, 30.22, floor(gallery, 30.2), 3.12);
  gallery.box('Shop soffit', 20.77, 30.71, -0.03, 0.83, 3.33, 3.49);
  gallery.box('Gallery limestone', 20.77, 30.71, -0.03, 0.81, 3.49, 3.98);
  gallery.box('Recess lining', 30.72, gallery.length, -0.04, 0.23, floor(gallery, gallery.length) - 0.12, 3.83);

  const portal = front('白楼与江口楼之间的过道', galleryEdge[1], cornerEdge[0]);
  const p = portal.length, y = floor(portal, p / 2);
  // Only the visible first span is roofed. The rear opens into the mapped lot.
  // Bake the loss of skylight with depth, so looking obliquely into the opening
  // preserves its two reveals. The old street exposure shows light at the far end.
  portal.shade = v => {
    const depth = -(v.x - portal.origin[0]) * portal.dz + (v.z - portal.origin[1]) * portal.dx;
    return Math.max(0.11, Math.min(1, 0.88 + depth * 0.19));
  };
  portal.box('Passage soffit', -0.12, p + 0.12, -5.8, 0.28, y + 3.14, y + 3.49);
  portal.box('Inner passage render', -0.14, 0.115, -5.82, 0.24, y - 0.20, y + 3.15);
  portal.box('Inner passage render', p - 0.15, p + 0.14, -5.82, 0.24, y - 0.20, y + 3.15);
  // The drawn paving at d=0 and -5.8 is at -0.185 m and -0.082 m.
  portal.section('Covered paving', 0.09, p - 0.12, [[-5.81, -0.15], [0.22, -0.26],
    [0.22, -0.173], [-5.81, -0.064]]);
  portal.shade = undefined;
  portal.box('Gallery limestone', -0.17, p + 0.17, -0.24, 0.32, y + 3.48, y + 3.81);
  // The portal carries the white gallery. The lower grill and open balconies
  // sit above the clear passage, with daylight at the rear of its first span.
  const pitch = (23.1 - 3.44) / 6, slab = 0.93034 + 3.44 + 0.27;
  portal.box('Gallery limestone', -0.15, p + 0.15, -2.32, 0.25, y + 3.80, slab);
  for (let i = 0; i < 6; i++) {
    const deck = slab + i * pitch;
    portal.box('Gallery limestone', -0.15, p + 0.15, -2.32, 0.25, deck - 0.10, deck + 0.05);
    portal.box('Recess lining', -0.15, 0.04, -2.32, 0.22, deck, deck + pitch);
    portal.box('Recess lining', p - 0.05, p + 0.15, -2.32, 0.22, deck, deck + pitch);
    portal.box('River display glass', -0.06, p + 0.06, -2.32, -2.26, deck, deck + pitch);
    portal.box('Gallery parapet', -0.15, p + 0.15, 0.02, 0.22, deck, deck + 0.67);
    portal.box('Gallery cap', -0.15, p + 0.15, -0.01, 0.25, deck + 0.67, deck + 0.73);
    if (i === 0) {
      for (let u = 0.07; u < p; u += 0.16)
        portal.box('Window aluminium', u, u + 0.026, 0.07, 0.095, deck + 0.73, deck + pitch - 0.1);
      portal.box('Window aluminium', 0, p, 0.07, 0.11, deck + 1.72, deck + 1.76);
    }
  }
  portal.box('Gallery limestone', -0.15, p + 0.15, -2.32, 0.28, slab + 6 * pitch - 0.12, slab + 6 * pitch + 0.04);

  const corner = front('江口右侧相邻铺面与窗台', ...cornerEdge);
  const end = corner.length, avenue = front('右侧窗台沿沿江大道转面', cornerEdge[1], [-146.16, 90.14]);
  windowBay(corner, 0.39, 3.47, floor(corner, 3.4), 3.15, { sill: 0.36, transom: 2.50 });
  windowBay(corner, 3.69, 6.56, floor(corner, 6.5), 3.12, { door: true, divisions: [5.40], transom: 2.48 });
  windowBay(corner, 7.12, 10.35, floor(corner, 10.3), 2.95, { door: true, divisions: [8.07] });
  shutter(corner, 10.77, 14.01, floor(corner, 14), 2.65);
  // The top of the facing is at (251,187) in the 640x360 avenue view.
  // The next panorama independently places the same cap at (609,186) in
  // the 880x330 side view. Their device height is 2.32 m above the road.
  const base = floor(corner, end - 0.2), sill = 0.89, top = base + 3.60;
  for (const [f, a, b, division] of [[corner, 14.55, end, end - 1.91], [avenue, 0, 3.35, 1.53]]) {
    f.box('Corner plinth', a, b, -0.08, 0.32, base - 0.18, sill);
    f.box('Service sill', a, b, -0.065, 0.38, sill - 0.067, sill + 0.015);
    windowBay(f, a + 0.11, b - 0.11, sill, top, { sill: 0.035, divisions: [division] });
  }
  mitre(corner, avenue, 'Corner plinth', 0.32, base - 0.18, sill);
  mitre(corner, avenue, 'Service sill', 0.38, sill - 0.067, sill + 0.015);
  const turn = corner.dx * avenue.dz - corner.dz * avenue.dx;
  const offset = -0.323 * turn / (1 + corner.dx * avenue.dx + corner.dz * avenue.dz);
  const low = base - 0.18, high = sill - 0.067;
  // Mirrored clean tile courses from 26174849T, 205° / -5.2°, HFOV 19°,
  // x=221..283, y=165..198 of the 550x300 crop. Excludes the tree shadow.
  const run = (end + offset - 14.55) / 1.12;
  corner.print('River corner facing tile', 14.55, end + offset, 0.323, low, high, 0, run, (high - low) / 0.62);
  avenue.print('River corner facing tile', -offset, 3.35, 0.323, low, high, run, run + (3.35 + offset) / 1.12, (high - low) / 0.62);
}
