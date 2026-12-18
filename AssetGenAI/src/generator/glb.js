import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

export async function exportGlb(object) {
  // Node has Blob, but Three.js also uses FileReader to write the GLB container.
  globalThis.FileReader ??= class FileReader {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((result) => {
        this.result = result;
        this.onloadend?.();
      }, (error) => {
        this.error = error;
        this.onerror?.();
      });
    }
  };
  try {
    return Buffer.from(await new GLTFExporter().parseAsync(object, { binary: true }));
  } finally {
    object.traverse((child) => {
      child.geometry?.dispose();
      child.material?.dispose();
    });
  }
}
