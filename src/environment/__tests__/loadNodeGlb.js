import { Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Keep the real mesh and material in the physics tests. Node cannot decode
// the embedded images through GLTFLoader's browser image loader.
export function loadNodeGlb(bytes) {
  const loader = new GLTFLoader().register((parser) => ({
    name: 'node-test-embedded-png',
    async loadTexture(index) {
      const { source } = parser.json.textures[index];
      const { bufferView, mimeType, name } = parser.json.images[source];
      if (mimeType !== 'image/png' || !Number.isInteger(bufferView)) {
        throw new Error('Expected an embedded PNG in the Fort Sable GLB.');
      }
      const image = new DataView(await parser.getDependency('bufferView', bufferView));
      if (image.getUint32(0) !== 0x89504e47 || image.getUint32(4) !== 0x0d0a1a0a ||
          image.getUint32(12) !== 0x49484452) {
        throw new Error(`Invalid embedded PNG: ${name}`);
      }
      const texture = new Texture({ width: image.getUint32(16), height: image.getUint32(20) });
      texture.name = name;
      return texture;
    },
  }));
  return loader.parseAsync(Uint8Array.from(bytes).buffer, '');
}
