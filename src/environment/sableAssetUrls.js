const urls = import.meta.glob(
  './assets/sable_*.{glb,png}',
  { eager: true, query: '?url', import: 'default' },
);

export function sableAssetUrl(name) {
  const url = urls[`./assets/${name}`];
  if (!url) throw new Error(`Missing Fort Sable asset: ${name}.`);
  return url;
}
