import { Color, Vector3 } from 'three';
import { packGlb } from './glb.mjs';
import { riverMouth } from './river-mouth.mjs';

// Place closed sections in facade metres. Positive depth faces the street.
// Group by frontage and material so opposite sides cull independently.
class Front {
  constructor(builder, name, a, b) {
    this.builder = builder;
    this.name = name;
    this.origin = a;
    this.length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    this.dx = (b[0] - a[0]) / this.length;
    this.dz = (b[1] - a[1]) / this.length;
  }

  point(u, d, h) {
    return new Vector3(
      this.origin[0] + this.dx * u - this.dz * d,
      h,
      this.origin[1] + this.dz * u + this.dx * d,
    );
  }

  section(material, a, b, profile) {
    const sides = profile.map(([d, h]) => [this.point(a, d, h), this.point(b, d, h)]);
    const centre = new Vector3();
    for (const pair of sides) for (const p of pair) centre.add(p);
    centre.divideScalar(2 * sides.length);
    const face = (points) => this.builder.face(this.name, material, points, centre, undefined, this.shade);
    sides.forEach(([left, right], i) => {
      const next = sides[(i + 1) % sides.length];
      face([left, right, next[1], next[0]]);
    });
    face(sides.map((pair) => pair[0]));
    face(sides.map((pair) => pair[1]));
  }

  box(material, a, b, back, front, lo, hi) {
    this.section(material, a, b, [
      [back, lo],
      [front, lo],
      [front, hi],
      [back, hi],
    ]);
  }

  slab(material, outline, lo, hi) {
    const lower = outline.map(([u, d]) => this.point(u, d, lo));
    const upper = outline.map(([u, d]) => this.point(u, d, hi));
    const centre = lower.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(lower.length);
    centre.y = (lo + hi) / 2;
    const face = points => this.builder.face(this.name, material, points, centre);
    face(lower);
    face(upper);
    for (let i = 0; i < lower.length; i++) {
      const j = (i + 1) % lower.length;
      face([lower[i], lower[j], upper[j], upper[i]]);
    }
  }

  print(material, a, b, d, lo, hi, left = 0, right = 1, bottom = 1) {
    this.builder.face(
      this.name,
      material,
      [this.point(a, d, hi), this.point(b, d, hi), this.point(b, d, lo), this.point(a, d, lo)],
      this.point((a + b) / 2, d - 0.2, (lo + hi) / 2),
      [
        [left, 0],
        [right, 0],
        [right, bottom],
        [left, bottom],
      ],
    );
  }

  band(material, path, thickness, lo, hi) {
    // Each segment has its measured return in plan. Share the two cross
    // sections at the join so a grazing view cannot see daylight at a bend.
    for (let i = 1; i < path.length; i++) {
      const [u0, d0] = path[i - 1],
        [u1, d1] = path[i];
      const ring = (u, d) =>
        [
          [d - thickness, lo],
          [d, lo],
          [d, hi],
          [d - thickness, hi],
        ].map(([v, y]) => this.point(u, v, y));
      const a = ring(u0, d0),
        b = ring(u1, d1);
      const centre = this.point((u0 + u1) / 2, (d0 + d1 - thickness) / 2, (lo + hi) / 2);
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4;
        this.builder.face(this.name, material, [a[j], b[j], b[k], a[k]], centre);
      }
      if (i === 1) this.builder.face(this.name, material, a, centre);
      if (i === path.length - 1) this.builder.face(this.name, material, b, centre);
    }
  }
}

function florist(builder, grade) {
  // The October salon sign turns at u=0. Its printed face starts at -2.83 m.
  // In the February report the corresponding pixels are x=1222 and 1072.
  const f = new Front(builder, '金帝花店与相邻铺面', [-123.31, -27.67], [-122.608956, -28.383118]);
  const u = (x) => 0.04 + ((((x - 1222) * 2.87) / 150) * (1072 - 110)) / (x - 110);
  const join = -2.83,
    flowerEnd = u(875),
    shutterEnd = u(676);
  const sill = (a, b) => Math.min(...[a, b].map((s) => grade(f.point(s, 1.85, 0))));

  // A single folded return runs from the florist into the older enamel salon
  // box. Its soffit must remain visible to someone standing at the glass.
  f.box('Enamel surround', shutterEnd, join, -0.1, 1.57, 5.68, 6.65);
  f.box('Shop soffit', shutterEnd, join, -0.11, 1.58, 5.64, 5.69);
  f.box('Metal drip', shutterEnd, join, 1.56, 1.62, 5.65, 5.72);
  f.box('Metal drip', shutterEnd, join, 1.56, 1.62, 6.62, 6.68);
  f.box('Florist sign rim', flowerEnd, join, 1.568, 1.608, 5.76, 6.57);
  f.print('Florist photographed lettering', flowerEnd + 0.055, join - 0.038, 1.612, 5.8, 6.54);
  f.box('Pale fascia', shutterEnd + 0.07, flowerEnd - 0.045, 1.568, 1.605, 5.78, 6.55);
  f.print('Adjacent visible sign print', shutterEnd + 0.07, flowerEnd - 0.045, 1.61, 5.81, 6.52);

  // Only the parts of the dark opening and the adjoining shutter visible
  // above the parked bicycles are resolved. Seat the sill below the apron.
  const bays = [
    [u(678), u(762), 'shutter'],
    [u(769), u(862), 'window'],
    [u(878), u(930), 'window'],
    [u(938), u(1020), 'door'],
    [u(1027), join, 'window'],
  ];
  let last = shutterEnd;
  for (const [a, b, type] of bays) {
    const bottom = sill(a, b) - 0.06,
      head = type === 'shutter' ? 5.32 : 5.36;
    const pane = type === 'door' ? 0.11 : 0.22;
    if (a > last) f.box('Shop jamb', last, a, -0.24, 0.48, sill(last, a) - 0.025, 5.655);
    last = b;
    f.box('Shop jamb', a - 0.085, b + 0.085, -0.24, 0.5, head, 5.655);
    for (const edge of [a, b]) f.box('Shop jamb', edge - 0.065, edge + 0.065, -0.24, 0.5, bottom, head);
    if (type === 'shutter') {
      f.box('Ivory shutter', a, b, -0.15, 0.21, bottom, head);
      for (let h = bottom + 0.085; h < head - 0.04; h += 0.085) {
        f.section('Shutter seams', a + 0.035, b - 0.035, [
          [0.208, h - 0.013],
          [0.23, h],
          [0.208, h + 0.012],
        ]);
      }
    } else {
      f.box(
        type === 'door' ? 'Door glass' : 'Shop glass',
        a + 0.045,
        b - 0.045,
        -0.18,
        pane,
        bottom,
        head - 0.045,
      );
      for (const edge of [a + 0.072, b - 0.072])
        f.box('Dark joinery', edge - 0.023, edge + 0.023, pane, 0.31, bottom, head);
      f.box('Dark joinery', a + 0.04, b - 0.04, pane, 0.31, head - 0.06, head + 0.01);
      if (type === 'door') {
        const mid = (a + b) / 2;
        f.box('Dark joinery', mid - 0.021, mid + 0.021, pane, 0.22, bottom, head - 0.05);
        for (const pull of [mid - 0.115, mid + 0.115]) {
          f.box('Door pull steel', pull - 0.016, pull + 0.016, 0.237, 0.273, bottom + 0.59, bottom + 1.57);
          for (const h of [bottom + 0.64, bottom + 1.52]) {
            f.box('Door pull steel', pull - 0.022, pull + 0.022, pane, 0.25, h - 0.022, h + 0.022);
          }
        }
        // Both fixtures flank the double glass door in the report. Keep the
        // source pixels of the small illuminated characters and the dark plate.
        f.box('Dark joinery', a - 0.17, a + 0.11, 0.49, 0.565, 4.85, 5.43);
        f.print('Florist door fittings', a - 0.145, a + 0.086, 0.57, 4.88, 5.4, 0.01, 0.49);
        f.box('Red door jamb', b - 0.07, b + 0.27, 0.37, 0.503, 4.12, 5.47);
        f.print('Florist door fittings', b - 0.045, b + 0.24, 0.51, 4.87, 5.44, 0.51, 0.99);
      }
    }
  }
}

function adjoiningShops(builder, grade) {
  const buildings = [
    [
      '双山花楼底商',
      [-117.98, 1.55],
      [-127.54, 11.94],
      [
        [0.17, 3.03],
        [0.5, 3.37],
        [0.827, 3.02],
      ],
      7.6065,
    ],
    [
      '直檐楼底商',
      [-127.54, 11.94],
      [-136.66, 21.64],
      [
        [0.154, 2.56],
        [0.502, 3.02],
        [0.841, 2.54],
      ],
      7.5365,
    ],
  ];
  for (const [name, a, b, bays, rear] of buildings) {
    const f = new Front(builder, name, a, b);
    // On the older row the high oblique image and the reverse walk show a
    // stepped reddish shop cornice below the arched windows and above glazing.
    f.section('Shop cornice', 0.12, f.length - 0.12, [
      [-0.02, rear - 0.49],
      [0.28, rear - 0.49],
      [0.34, rear - 0.44],
      [0.34, rear - 0.38],
      [0.24, rear - 0.38],
      [0.24, rear - 0.26],
      [0.17, rear - 0.22],
      [-0.02, rear - 0.22],
    ]);
    for (const [fraction, width] of bays) {
      const mid = fraction * f.length,
        left = mid - width / 2,
        right = mid + width / 2;
      const bottom = grade(f.point(mid, 1.95, 0)) + 0.04;
      // The older frame and canopy already have depth. Set the new glazing
      // inside that opening, with returns visible on both oblique approaches.
      const doorHead = rear - 0.86;
      f.box('Warm shop header', left, right, -0.21, 0.09, doorHead, rear - 0.46);
      f.box('Shop cornice', left - 0.05, right + 0.05, 0.08, 0.19, doorHead - 0.044, doorHead + 0.035);
      const stile = left + width * 0.4;
      for (const [x0, x1, depth, mat] of [
        [left + 0.06, stile, -0.065, 'Shop glass'],
        [stile, right - 0.06, -0.175, 'Door glass'],
      ]) {
        f.box(mat, x0, x1, -0.245, depth, bottom, doorHead - 0.045);
        for (const edge of [x0, x1])
          f.box('Bronze joinery', edge - 0.025, edge + 0.025, -0.24, 0.016, bottom, doorHead);
      }
      f.box('Bronze joinery', left + 0.06, right - 0.06, -0.18, 0.018, doorHead - 0.39, doorHead - 0.345);
    }
  }
}

function riversideGalleries(builder) {
  // The opening street photo and the aerial show enclosed windows at the
  // near end and open, white-fronted balconies continuing down the block.
  // Use the slab levels of the existing seven-storey mapped shell. The
  // separately streamed ground floor follows the same footprint.
  const f = new Front(builder, '近江白楼临街阳台', [-136.66, 21.64], [-160.42, 47.25]);
  const pitch = (23.1 - 3.44) / 6;
  for (let level = 0; level < 5; level++) {
    const deck = 0.93034 + 3.44 + level * pitch + 0.27;
    // The aerial resolves one stack of rounded projections between two
    // straighter runs. Their short end walls and undersides show on the return walk.
    const runs = [
      [
        [0.36, 1.065],
        [5.37, 1.065],
        [5.72, 0.88],
        [10.82, 0.88],
      ],
      [
        [11.19, 0.92],
        [14.45, 0.92],
        [14.74, 1.25],
        [15.09, 1.48],
        [15.56, 1.58],
        [17.5, 1.58],
        [17.97, 1.49],
        [18.34, 1.26],
        [18.6, 0.94],
        [21.18, 0.94],
      ],
      [
        [21.54, 0.93],
        [25.52, 0.93],
        [25.88, 1.12],
        [31.04, 1.12],
      ],
    ];
    for (const run of runs) {
      f.band('Gallery limestone', run, 1.02, deck - 0.13, deck + 0.015);
      f.band('Gallery parapet', run, 0.14, deck + 0.015, deck + 0.61);
      f.band(
        'Gallery cap',
        run.map(([u, d]) => [u, d + 0.028]),
        0.2,
        deck + 0.61,
        deck + 0.68,
      );
      for (const [u, d] of [run[0], run.at(-1)]) {
        f.box('Gallery parapet', u - 0.052, u + 0.052, 0.035, d - 0.02, deck, deck + 0.63);
      }
    }
    // The return of the near glazed stack is visible above the gabled shops.
    if (level < 2) continue;
    const end = 5.32;
    f.box('Gallery glass', 0.39, end, 0.98, 1.001, deck + 0.68, deck + 2.5);
    f.box('Gallery glass', 0.392, 0.413, 0.12, 1, deck + 0.68, deck + 2.5);
    for (const x of [0.41, 1.64, 2.86, 4.07, end - 0.025]) {
      f.box('Window aluminium', x - 0.022, x + 0.022, 0.976, 1.033, deck + 0.67, deck + 2.51);
    }
    for (const h of [deck + 0.69, deck + 1.97, deck + 2.5]) {
      f.box('Window aluminium', 0.38, end, 0.976, 1.035, h - 0.022, h + 0.022);
      f.box('Window aluminium', 0.374, 0.417, 0.12, 1.035, h - 0.022, h + 0.022);
    }
  }
}

// Generate one binary primitive per finish in each frontage. Colours below
// are sRGB field swatches. glTF baseColorFactor is linear.
const palette = {
  'Enamel surround': ['#c9c7bb', 0.64],
  'Shop soffit': ['#c1b9a8', 0.9],
  'Metal drip': ['#9c9e97', 0.44, 0.27],
  'Florist sign rim': ['#565b57', 0.55, 0.25],
  'Florist photographed lettering': ['#ffffff', 0.61],
  'Pale fascia': ['#cfcac0', 0.76],
  'Adjacent visible sign print': ['#ffffff', 0.72],
  'Shop jamb': ['#b4ab98', 0.85],
  'Ivory shutter': ['#baad93', 0.68, 0.13],
  'Shutter seams': ['#9c927d', 0.66, 0.12],
  'Dark joinery': ['#333b38', 0.54, 0.24],
  'Shop glass': ['#344848', 0.24, 0.26],
  'Door glass': ['#293a39', 0.29, 0.25],
  'Door pull steel': ['#b1b7b3', 0.33, 0.6],
  'Red door jamb': ['#7c302e', 0.76],
  'Florist door fittings': ['#ffffff', 0.57],
  'Shop cornice': ['#805244', 0.72],
  'Warm shop header': ['#67473c', 0.74],
  'Bronze joinery': ['#574b3e', 0.53, 0.22],
  'Gallery limestone': ['#b8b7ad', 0.87],
  'Gallery parapet': ['#d1d2cb', 0.85],
  'Gallery cap': ['#b7b9b7', 0.68],
  'Gallery glass': ['#6d838b', 0.29, 0.24],
  'Window aluminium': ['#717b79', 0.5, 0.25],
  'Entrance stone': ['#827e74', 0.88],
  'Corner plinth': ['#85756b', 0.82],
  'Recess lining': ['#9a9286', 0.86],
  'Passage soffit': ['#989285', 0.9],
  'Inner passage render': ['#696152', 0.94],
  'Covered paving': ['#837d71', 0.94],
  'River corner facing tile': ['#ffffff', 0.86],
  'Service sill': ['#a9a698', 0.78],
  'River display glass': ['#435355', 0.32, 0.19],
  'River entry glass': ['#2e3a3a', 0.38, 0.18],
};

export function buildStorefronts(grade, sign, adjacentPrint, fittings) {
  return buildModel((builder) => {
    florist(builder, grade);
    adjoiningShops(builder, grade);
    riversideGalleries(builder);
  }, [sign, adjacentPrint, fittings]);
}

export function buildRiverMouth(grade, facing) {
  return buildModel(builder => riverMouth((...args) => new Front(builder, ...args), grade), [facing]);
}

function buildModel(draw, prints = []) {
  const groups = new Map();
  const builder = {
    face(group, material, points, centre, uv, shade) {
      if (!groups.has(group)) groups.set(group, new Map());
      const parts = groups.get(group);
      if (!parts.has(material)) parts.set(material, { positions: [], normals: [], uvs: [], indices: [] });
      const part = parts.get(material),
        start = part.positions.length / 3;
      const n = new Vector3()
        .subVectors(points[1], points[0])
        .cross(new Vector3().subVectors(points[2], points[0]))
        .normalize();
      const flip = n.dot(new Vector3().subVectors(points[0], centre)) < 0;
      if (flip) n.negate();
      points.forEach((point, i) => {
        part.positions.push(...point.toArray());
        part.normals.push(...n.toArray());
        if (uv) part.uvs.push(...uv[i]);
        if (shade) {
          const light = shade(point);
          (part.colors ??= []).push(light, light, light);
        }
      });
      for (let i = 1; i < points.length - 1; i++) {
        part.indices.push(start, start + (flip ? i + 1 : i), start + (flip ? i : i + 1));
      }
    },
  };
  draw(builder);
  const model = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
    meshes: [],
    materials: [],
    buffers: [{ byteLength: 0 }],
    bufferViews: [],
    accessors: [],
  };
  const chunks = [];
  function view(bytes, target) {
    const byteOffset = model.buffers[0].byteLength;
    const padding = (4 - (bytes.length % 4)) % 4;
    const key =
      model.bufferViews.push({
        buffer: 0,
        byteOffset,
        byteLength: bytes.length,
        ...(target ? { target } : {}),
      }) - 1;
    chunks.push(bytes, Buffer.alloc(padding));
    model.buffers[0].byteLength += bytes.length + padding;
    return key;
  }
  function accessor(list, components, indices = false) {
    const items = indices ? new Uint16Array(list) : new Float32Array(list);
    const data = {
      bufferView: view(Buffer.from(items.buffer), indices ? 34963 : 34962),
      componentType: indices ? 5123 : 5126,
      count: items.length / components,
      type: ['', 'SCALAR', 'VEC2', 'VEC3'][components],
    };
    if (components === 3) {
      const axes = [0, 1, 2].map((i) => items.filter((_, n) => n % 3 === i));
      data.min = axes.map((values) => Math.min(...values));
      data.max = axes.map((values) => Math.max(...values));
    }
    return model.accessors.push(data) - 1;
  }
  if (prints.length) {
    model.textures = prints.map((_, source) => ({ source }));
    model.images = prints.map((bytes, i) => ({ bufferView: view(bytes), mimeType: i ? 'image/png' : 'image/jpeg' }));
  }
  const used = new Set([...groups.values()].flatMap(parts => [...parts.keys()]));
  const finishes = Object.keys(palette).filter(name => used.has(name));
  for (const name of finishes) {
    const [color, roughnessFactor, metallicFactor = 0] = palette[name];
    const pbr = { baseColorFactor: [...new Color(color).toArray(), 1], roughnessFactor, metallicFactor };
    if (name === 'Florist photographed lettering' || name === 'River corner facing tile') pbr.baseColorTexture = { index: 0 };
    if (name === 'Florist door fittings') pbr.baseColorTexture = { index: 2 };
    const material = { name, pbrMetallicRoughness: pbr };
    if (name === 'Adjacent visible sign print') {
      pbr.baseColorTexture = { index: 1 };
      material.alphaMode = 'MASK';
      material.alphaCutoff = 0.5;
    }
    model.materials.push(material);
  }
  for (const [name, parts] of groups) {
    const primitives = [];
    for (const [mat, p] of parts) {
      const attributes = { POSITION: accessor(p.positions, 3), NORMAL: accessor(p.normals, 3) };
      if (p.uvs.length) attributes.TEXCOORD_0 = accessor(p.uvs, 2);
      if (p.colors) attributes.COLOR_0 = accessor(p.colors, 3);
      primitives.push({ attributes, indices: accessor(p.indices, 1, true), material: finishes.indexOf(mat) });
    }
    const mesh = model.meshes.push({ name, primitives }) - 1;
    model.scenes[0].nodes.push(model.nodes.push({ name, mesh }) - 1);
  }
  return packGlb(model, Buffer.concat(chunks));
}
