import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PREVIEW_FORMAT, SAMPLE_STRIDE, samplePreviewHeight } from '../src/format.js';
import { digestOf, loadAssets } from './assets.js';
import { attachSurfaceControls } from './terrainMaterials.js';
import './style.css';

const status = document.querySelector('#status');
const viewer = document.querySelector('#viewer');
const buttons = [...document.querySelectorAll('[data-view]')];
const variation = new URLSearchParams(location.search).get('variation');

async function load(filename) {
  const prefix = variation ? `/environment/variations/${encodeURIComponent(variation)}` : '/environment';
  const response = await fetch(`${prefix}/${filename}`);
  if (!response.ok) throw new Error('Preview data is missing. Run npm run generate from AssetGenAI.');
  return response;
}

function compoundOutline({ size, elevation }) {
  const half = size / 2;
  const points = [[-half, -half], [-half, half], [half, half], [half, -half]]
    .map(([x, z]) => new THREE.Vector3(x, elevation + 0.12, z));
  const material = new THREE.LineBasicMaterial({ color: 0xffe6a3 });
  return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), material);
}

function scrubOverlay(scrub, data, samples) {
  const positions = [];
  for (const patch of scrub?.patches ?? []) {
    let seed = patch.shapeSeed;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const dots = Math.ceil(8 + patch.radius * 14 * patch.density);
    for (let i = 0; i < dots; i++) {
      const angle = random() * Math.PI * 2;
      const radius = patch.radius * Math.sqrt(random());
      const x = patch.x + radius * Math.cos(angle), z = patch.z + radius * Math.sin(angle);
      positions.push(x, samplePreviewHeight(data.grid, samples, x, z) + 0.1, z);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const size = 16, sprite = new Uint8Array(size * size * 4);
  for (let z = 0, i = 0; z < size; z++) {
    for (let x = 0; x < size; x++, i += 4) {
      const r = Math.hypot((x + 0.5) * 2 / size - 1, (z + 0.5) * 2 / size - 1);
      sprite[i] = sprite[i + 1] = sprite[i + 2] = 255;
      sprite[i + 3] = 255 * Math.max(0, Math.min(1, (1 - r) * 2.8));
    }
  }
  const map = new THREE.DataTexture(sprite, size, size);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const material = new THREE.PointsMaterial({
    map, color: 0x676742, size: 0.59, transparent: true, opacity: 0.68, depthWrite: false,
  });
  return new THREE.Points(geometry, material);
}

function openViewer(data, samples, report, { terrain, roads, rocks, roadCount, scrub }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xafc4d2);
  const camera = new THREE.PerspectiveCamera(47, 1, 1.2, 3000);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  const tarmac = roads.getObjectByName('main-road')?.material;
  for (const map of [tarmac?.map, tarmac?.normalMap]) {
    if (map) map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }
  viewer.append(renderer.domElement);

  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.minDistance = 1.5;
  const extent = Math.max(data.dimensions.width, data.dimensions.depth);
  orbit.maxDistance = extent * 4;
  orbit.maxPolarAngle = Math.PI * 0.52;
  const scrubPoints = scrubOverlay(scrub, data, samples);
  scene.add(terrain, roads, rocks, scrubPoints);
  const ground = terrain.getObjectByName('desert-ground');
  const compound = [terrain.getObjectByName('base-surface'), terrain.getObjectByName('base-transition')];
  const outline = compoundOutline(data.base);
  scene.add(outline, new THREE.HemisphereLight(0xf1f4ff, 0xb0a294, 1.65));
  const sun = new THREE.DirectionalLight(0xffe9cf, 2.15);
  sun.position.set(-extent * 0.85, extent * 0.43, -extent * 0.39);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -extent * 0.75;
  sun.shadow.camera.right = sun.shadow.camera.top = extent * 0.75;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = extent * 2.1;
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.12;
  sun.shadow.bias = -0.00015;
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  scene.add(sun);

  const draw = () => {
    // Keep useful depth precision at both walking distance and the overhead view.
    const near = Math.max(0.35, camera.position.distanceTo(orbit.target) / 80);
    if (Math.abs(camera.near - near) > 0.02) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    renderer.render(scene, camera);
  };
  let view = 'overhead';
  const boundary = document.querySelector('#boundary');
  boundary.addEventListener('change', () => {
    outline.visible = boundary.checked;
    draw();
  });
  outline.visible = boundary.checked;
  let surfaceLayer = 'material';
  const desertToggle = document.querySelector('#terrain'), baseToggle = document.querySelector('#base');
  const roadToggle = document.querySelector('#road'), rocksToggle = document.querySelector('#rocks');
  const scrubToggle = document.querySelector('#scrub');
  function applyLayers() {
    const showObjects = surfaceLayer === 'material' || surfaceLayer === 'shape';
    ground.visible = desertToggle.checked;
    for (const mesh of compound) mesh.visible = baseToggle.checked;
    roads.visible = showObjects && roadToggle.checked;
    rocks.visible = showObjects && rocksToggle.checked;
    scrubPoints.visible = !!scrub && showObjects && scrubToggle.checked;
    sun.shadow.needsUpdate = true;
    draw();
  }
  for (const input of [desertToggle, baseToggle, roadToggle, rocksToggle, scrubToggle]) input.addEventListener('change', applyLayers);
  document.querySelector('[data-view="road"]').hidden = !data.mainRoad;
  document.querySelector('[data-view="crossing"]').hidden = !data.roadCrossing;
  document.querySelector('#road-control').hidden = !roadCount;
  document.querySelector('[value="road"]').hidden = !roadCount;
  document.querySelector('#rock-control').hidden = !rocks.children.length;
  document.querySelector('#scrub-control').hidden = !scrub;

  function setView(next) {
    view = next;
    const { size, elevation } = data.base;
    if (view === 'ground') {
      if (variation) {
        camera.position.set(-size * 0.345, elevation + 3.2, -size * 0.062);
        orbit.target.set(-size * 0.25, elevation + 0.45, -size * 0.033);
      } else {
        camera.position.set(-size * 0.37, elevation + 2.1, -size * 0.35);
        orbit.target.set(size * 0.13, elevation + 2.3, size * 0.32);
      }
    } else if (view === 'gully') {
      const { centerX, centerZ, width, direction } = data.gully;
      const angle = THREE.MathUtils.degToRad(direction);
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const across = width * 1.38;
      const x = centerX + 52 * dx + across * dz;
      const z = centerZ + 52 * dz - across * dx;
      camera.position.set(x, samplePreviewHeight(data.grid, samples, x, z) + 28, z);
      orbit.target.set(centerX - 37 * dx, samplePreviewHeight(data.grid, samples, centerX, centerZ), centerZ - 37 * dz);
    } else if (view === 'crossing' && data.roadCrossing) {
      const { x, z } = data.roadCrossing;
      const { start, end } = data.mainRoad;
      const len = Math.hypot(end.x - start.x, end.z - start.z);
      const dx = (end.x - start.x) / len, dz = (end.z - start.z) / len;
      if (data.mainRoad.material.wornTarmac) {
        const cameraX = x - dx * 7 + dz * 49, cameraZ = z - dz * 7 - dx * 49;
        camera.position.set(cameraX, samplePreviewHeight(data.grid, samples, cameraX, cameraZ) + 17, cameraZ);
        orbit.target.set(x + dx * 4 - dz * 3, samplePreviewHeight(data.grid, samples, x, z) + 2, z + dz * 4 + dx * 3);
      } else {
        const cameraX = x - dx * 14 + dz * 12, cameraZ = z - dz * 14 - dx * 12;
        camera.position.set(cameraX, samplePreviewHeight(data.grid, samples, cameraX, cameraZ) + 4.1, cameraZ);
        orbit.target.set(x + dx * 14 - dz * 12, samplePreviewHeight(data.grid, samples, x, z) + 2.4, z + dz * 14 + dx * 12);
      }
    } else if (view === 'road' && data.mainRoad?.material.wornTarmac) {
      const { start, end } = data.mainRoad;
      const length = Math.hypot(end.x - start.x, end.z - start.z);
      const dx = (end.x - start.x) / length, dz = (end.z - start.z) / length;
      const x = start.x + dx * 104 + dz * 3.1, z = start.z + dz * 104 - dx * 3.1;
      const atX = start.x + dx * 110, atZ = start.z + dz * 110;
      camera.position.set(x, samplePreviewHeight(data.grid, samples, x, z) + 2.8, z);
      orbit.target.set(atX, samplePreviewHeight(data.grid, samples, atX, atZ) + 0.4, atZ);
    } else if (view === 'road' && data.mainRoad) {
      const { start, end } = data.mainRoad;
      const x = THREE.MathUtils.lerp(start.x, end.x, 0.14);
      const z = THREE.MathUtils.lerp(start.z, end.z, 0.14);
      const atX = THREE.MathUtils.lerp(start.x, end.x, 0.53);
      const atZ = THREE.MathUtils.lerp(start.z, end.z, 0.53);
      camera.position.set(x, samplePreviewHeight(data.grid, samples, x, z) + 10, z);
      orbit.target.set(atX, samplePreviewHeight(data.grid, samples, atX, atZ) + 4, atZ);
    } else {
      const fit = extent * (variation ? 1.22 : 1.10) / Math.min(1, camera.aspect);
      camera.position.set(0, fit * 0.98, -fit * (variation ? 0.58 : 0.77));
      orbit.target.set(0, elevation, 0);
    }
    orbit.update();
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.view === view));
    draw();
  }

  function resize() {
    camera.aspect = viewer.clientWidth / Math.max(1, viewer.clientHeight);
    camera.updateProjectionMatrix();
    renderer.setSize(viewer.clientWidth, viewer.clientHeight, false);
    if (view === 'overhead') setView(view);
    else draw();
  }

  for (const button of buttons) button.addEventListener('click', () => setView(button.dataset.view));
  window.addEventListener('resize', resize);
  orbit.addEventListener('change', draw);
  renderer.setAnimationLoop(() => orbit.update());
  resize();
  attachSurfaceControls([ground, ...compound], data, report, load, draw,
    Math.min(8, renderer.capabilities.getMaxAnisotropy()), (layer) => {
      surfaceLayer = layer;
      applyLayers();
    });
}

try {
  const [reportResponse, dataResponse, samplesResponse] = await Promise.all([
    load('validation_report.json'), load('terrain.json'), load('terrain_samples.f32'),
  ]);
  const [report, metadata, buffer] = await Promise.all([
    reportResponse.json(), dataResponse.arrayBuffer(), samplesResponse.arrayBuffer(),
  ]);
  const data = JSON.parse(new TextDecoder().decode(metadata));
  const hash = await digestOf(buffer);
  if (report.status !== 'passed' || report.stage < 4 || report.environmentId !== data.environmentId ||
      (variation && variation !== data.environmentId) ||
      report.generation !== data.generation || data.version !== PREVIEW_FORMAT ||
      data.grid.sha256 !== hash || report.files?.[data.grid.file]?.sha256 !== hash ||
      report.files?.['preview/terrain.json']?.sha256 !== await digestOf(metadata) ||
      buffer.byteLength !== data.grid.x.length * data.grid.z.length * SAMPLE_STRIDE * 4) {
    throw new Error('Preview data did not pass validation. Run npm run generate again.');
  }
  const binary = new DataView(buffer);
  const samples = Float32Array.from({ length: buffer.byteLength / 4 }, (_, i) => binary.getFloat32(i * 4, true));
  const assets = await loadAssets(data, report, load);
  openViewer(data, samples, report, assets);
  document.querySelector('#stage').textContent = 'ASSETGENAI · VALIDATED EXPORT';
  document.querySelector('#name').textContent = `${data.environmentId} — ${data.name}`;
  document.querySelector('#controls').disabled = false;
  const { width, depth } = data.dimensions;
  const size = data.base.size;
  const scrub = assets.scrub ? ` · ${assets.scrub.patches.length} scrub patches` : '';
  status.textContent = `${width} × ${depth} m terrain · ${size} × ${size} m compound · ${assets.rockCount} rocks${scrub} · North: +Z`;
} catch (error) {
  status.textContent = error.message || 'The terrain preview could not start.';
  status.dataset.error = 'true';
  console.error(error);
}
