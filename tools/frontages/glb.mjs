export function packGlb(model, bin) {
  const json = Buffer.from(JSON.stringify(model));
  const jsonLength = (json.length + 3) & ~3;
  const header = Buffer.alloc(20),
    chunk = Buffer.alloc(8);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + jsonLength + bin.length, 8);
  header.writeUInt32LE(jsonLength, 12);
  header.write('JSON', 16);
  chunk.writeUInt32LE(bin.length);
  chunk.write('BIN\0', 4);
  return Buffer.concat([header, json, Buffer.alloc(jsonLength - json.length, 0x20), chunk, bin]);
}
