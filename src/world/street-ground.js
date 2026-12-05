export function surfaceHeight(values, columns, rows, u, v) {
  const col = Math.round(u), row = Math.round(v);
  if (col < 0 || row < 0 || col >= columns || row >= rows) return 0;
  const nearest = values[row * columns + col];
  const i = Math.floor(u), j = Math.floor(v);
  if (!nearest || i < 0 || j < 0 || i + 1 >= columns || j + 1 >= rows) return nearest;
  const k = j * columns + i;
  const a = values[k], b = values[k + 1], c = values[k + columns], d = values[k + columns + 1];
  if (Math.max(a, b, c, d) - Math.min(a, b, c, d) > 7) return nearest;
  const t = u - i, s = v - j;
  return (a + t * (b - a)) * (1 - s) + (c + t * (d - c)) * s;
}

export function streetGround({ origin: [ox, oz], columns, rows, step }, cells, solids, obstacles, junction, paving) {
  const half = step / 2;
  const patches = new Map();
  if (paving && junction.tiles) {
    const side = junction.span + 1, size = side * side;
    junction.tiles.forEach((id, i) => patches.set(id, paving.subarray(i * size, (i + 1) * size)));
  }
  function detailedHeight(x, z) {
    if (!paving) return 0;
    const u = (x - junction.origin[0]) / junction.step, v = (z - junction.origin[1]) / junction.step;
    if (!junction.tiles) return surfaceHeight(paving, junction.columns, junction.rows, u, v);
    const { span, across } = junction;
    const col = Math.floor(u / span), row = Math.floor(v / span);
    if (col < 0 || col >= across || row < 0) return 0;
    const patch = patches.get(row * across + col);
    return patch ? surfaceHeight(patch, span + 1, span + 1, u - col * span, v - row * span) : 0;
  }
  function cell(i, j) {
    return i < 0 || j < 0 || i >= columns || j >= rows ? -1 : j * columns + i;
  }
  function inFurniture(x, z, pad = 0) {
    return obstacles.some(([cx, cz, ux, uz, width, depth]) => {
      const dx = x - cx, dz = z - cz;
      return Math.abs(dx * ux + dz * uz) < width / 2 + pad && Math.abs(dz * ux - dx * uz) < depth / 2 + pad;
    });
  }
  function height(x, z) {
    const u = (x - ox) / step, v = (z - oz) / step;
    const index = cell(Math.round(u), Math.round(v));
    // Bits 1–6 include walls and dated fittings in the standing body volume.
    if (!cells[index] || (solids?.[index] & 0x7e) || inFurniture(x, z)) return null;
    const finish = detailedHeight(x, z);
    if ((solids?.[index] & 0x80) && finish - cells[index] > 8) return null;
    return (finish || surfaceHeight(cells, columns, rows, u, v)) / 100 - 100;
  }
  function cameraClear(x, y, z, radius) {
    if (inFurniture(x, z, radius)) return false;
    const left = Math.ceil((x - radius - ox - half) / step);
    const right = Math.floor((x + radius - ox + half) / step);
    const top = Math.ceil((z - radius - oz - half) / step);
    const bottom = Math.floor((z + radius - oz + half) / step);
    for (let j = top; j <= bottom; j++) {
      for (let i = left; i <= right; i++) {
        const index = cell(i, j);
        if (!cells[index]) return false;
        const above = y - (cells[index] / 100 - 100);
        if (above <= radius) return false;
        const occupied = solids?.[index];
        if (!occupied) continue;
        const low = Math.max(0, Math.floor((above - radius) / step));
        const high = Math.min(31, Math.floor((above + radius) / step));
        for (let bit = low; bit <= high; bit++) if (occupied & (1 << bit)) return false;
      }
    }
    return true;
  }
  return { height, cameraClear };
}
