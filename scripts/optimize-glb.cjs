// Re-encodes embedded PNG textures as JPEG (smaller download), keeps geometry untouched.
// usage: node scripts/optimize-glb.cjs in.glb out.glb
const fs = require('fs');
const sharp = require(require('child_process').execSync('npm root -g').toString().trim() + '/sharp');
(async () => {
  const [inp, out] = process.argv.slice(2);
  const b = fs.readFileSync(inp);
  const jl = b.readUInt32LE(12);
  const j = JSON.parse(b.slice(20, 20 + jl).toString());
  const binLen = b.readUInt32LE(20 + jl);
  const bin = b.slice(20 + jl + 8, 20 + jl + 8 + binLen);
  // which images are used as baseColor of the printable material (replaced at runtime) -> tiny
  const printable = j.materials.find(m => m.name === 'fabric_Mat');
  const printableImg = j.textures[printable.pbrMetallicRoughness.baseColorTexture.index].source;
  const newImages = new Map();
  for (let i = 0; i < j.images.length; i++) {
    const bv = j.bufferViews[j.images[i].bufferView];
    const src = bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    const size = i === printableImg ? 256 : 1024;
    newImages.set(j.images[i].bufferView, await sharp(src).resize(size, size).jpeg({ quality: 85 }).toBuffer());
    j.images[i].mimeType = 'image/jpeg';
  }
  const chunks = []; let offset = 0;
  j.bufferViews.forEach((bv, idx) => {
    const data = newImages.get(idx) || bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; }
    bv.byteOffset = offset; bv.byteLength = data.length; chunks.push(data); offset += data.length;
  });
  let newBin = Buffer.concat(chunks);
  if (newBin.length % 4) newBin = Buffer.concat([newBin, Buffer.alloc(4 - newBin.length % 4)]);
  j.buffers[0].byteLength = newBin.length;
  let json = Buffer.from(JSON.stringify(j));
  if (json.length % 4) json = Buffer.concat([json, Buffer.alloc(4 - json.length % 4, 0x20)]);
  const header = Buffer.alloc(12); header.write('glTF', 0); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + json.length + 8 + newBin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.write('JSON', 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(newBin.length, 0); bh.writeUInt32LE(0x004E4942, 4);
  fs.writeFileSync(out, Buffer.concat([header, jh, json, bh, newBin]));
  console.log(out, (fs.statSync(inp).size / 1e6).toFixed(1) + 'MB ->', (fs.statSync(out).size / 1e6).toFixed(2) + 'MB');
})();
