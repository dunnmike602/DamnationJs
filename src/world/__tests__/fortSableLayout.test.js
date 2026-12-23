import { describe, expect, it } from 'vitest';
import compoundFinish from '../../../AssetGenAI/config/fort-sable-compound-finish.js';
import { buildLocationCatalog, discoverablePlaces } from '../../systems/map/MapCatalog.js';
import { fortSableModelUrls } from '../fortSableBlockout.js';
import { BASE_OFFSET, COMPOUND, FENCE_DEPTH, HANGARS, LAYOUT_SCALE, PLACEMENTS } from '../fortSableLayout.js';

const byId = (id) => PLACEMENTS.find((record) => record.id === id);

function footprint({ position, size, rotationY }) {
  const c = Math.abs(Math.cos(rotationY));
  const s = Math.abs(Math.sin(rotationY));
  const halfX = (size.x * c + size.z * s) / 2;
  const halfZ = (size.x * s + size.z * c) / 2;
  return {
    minX: position.x - halfX, maxX: position.x + halfX,
    minZ: position.z - halfZ, maxZ: position.z + halfZ,
  };
}

it('places four matching flags on the ground inside the parade corners', () => {
  const parade = byId('parade');
  const edges = footprint(parade);
  const flags = PLACEMENTS.filter(({ type }) => type === 'flag');
  expect(flags.map(({ id }) => id)).toEqual([
    'parade-flag-nw', 'parade-flag-ne', 'parade-flag-sw', 'parade-flag-se',
  ]);
  expect(fortSableModelUrls().filter((url) => url.endsWith('/FortSable/flag1.glb'))).toHaveLength(1);
  for (const flag of flags) {
    const east = flag.id.endsWith('e');
    const north = flag.id.split('-').at(-1).startsWith('n');
    const { x, y, z } = flag.position;
    expect(x).toBeCloseTo(east ? edges.maxX - 1.5 : edges.minX + 1.5, 9);
    expect(z).toBeCloseTo(north ? edges.maxZ - 1.5 : edges.minZ + 1.5, 9);
    expect(flag.size).toEqual(flags[0].size);
    expect(y - flag.size.y / 2).toBe(COMPOUND.elevation);
    expect(flag.pole.id).toBe(`${flag.id}-pole`);
    expect(flag.pole.position.x - x).toBeCloseTo(-0.9885, 3);
    const bounds = footprint(flag);
    expect(bounds.minX).toBeGreaterThan(edges.minX);
    expect(bounds.maxX).toBeLessThan(edges.maxX);
    expect(bounds.minZ).toBeGreaterThan(edges.minZ);
    expect(bounds.maxZ).toBeLessThan(edges.maxZ);
  }
});

describe('Fort Sable firing range', () => {
  it('joins the backstop and side walls without a gap or overlap at either corner', () => {
    const back = PLACEMENTS.filter(({ id }) => id.startsWith('range-wall-')).map(footprint);
    const west = PLACEMENTS.filter(({ id }) => id.startsWith('range-side-w-')).map(footprint);
    const east = PLACEMENTS.filter(({ id }) => id.startsWith('range-side-e-')).map(footprint);
    expect([back.length, west.length, east.length]).toEqual([3, 5, 5]);
    expect(back[0].minX).toBeCloseTo(west[0].minX, 9);
    expect(back.at(-1).maxX).toBeCloseTo(east[0].maxX, 9);
    expect(back[0].maxZ).toBeCloseTo(west[0].minZ, 9);
    expect(back.at(-1).maxZ).toBeCloseTo(east[0].minZ, 9);

    for (let i = 1; i < back.length; i += 1) expect(back[i].minX).toBeCloseTo(back[i - 1].maxX, 9);
    for (const side of [west, east]) {
      for (let i = 1; i < side.length; i += 1) expect(side[i].minZ).toBeCloseTo(side[i - 1].maxZ, 9);
    }

    expect(footprint(byId('range-sign-sw')).maxX).toBeLessThan(back[0].minX);
    expect(footprint(byId('range-sign-se')).minX).toBeGreaterThan(back.at(-1).maxX);
  });
});

describe('Fort Sable checkpoint', () => {
  it('adds 1 m to each booth dimension while preserving the base elevation and barrier clearance', () => {
    const booth = byId('checkpoint-gate');
    const barrier = byId('barrier-gate');
    const originalBoothFit = 5.1083591331269345;
    const originalWidth = 0.553 * originalBoothFit;
    const originalRoadsideEdge = (8.2 + originalWidth / 2) * LAYOUT_SCALE - originalWidth / 2;
    expect(booth.size.x).toBeCloseTo(originalWidth + 1, 9);
    expect(booth.size.z).toBeCloseTo(0.726 * originalBoothFit + 1, 9);
    expect(booth.size.y).toBe(5);
    expect(footprint(booth).minX).toBeCloseTo(originalRoadsideEdge + BASE_OFFSET.x - 100 * LAYOUT_SCALE, 9);
    expect(footprint(booth).minX).toBeGreaterThan(footprint(barrier).maxX);
    expect(booth.position.z).toBe(barrier.position.z);
    expect(barrier.size.x).toBe(1.1773);
    expect(barrier.size.y).toBeCloseTo(1.43, 9);
    expect(barrier.size.z).toBe(0.5631);
    expect(barrier.modelHeightScale).toBe(1.1);
    expect(booth.position.y - booth.size.y / 2).toBeCloseTo(COMPOUND.elevation - 0.96, 9);
    expect(barrier.position.y - barrier.size.y / 2).toBeCloseTo(COMPOUND.elevation + 0.04, 9);
  });
});

it('places the internal hangar switches on the copied Design Mode transform', () => {
  for (const { id, z } of HANGARS) {
    const zShift = (z - HANGARS[0].z) * LAYOUT_SCALE;
    const inside = byId(`${id}-switch-b`);
    expect(inside.worldMatrix).toEqual([
      -9.557517847866463e-17, 0, 0.4304323381823827, 0,
      0, 0.4267087632853471, 0, 0,
      -0.5421337244702037, 0, -1.2037786866652216e-16, 0,
      -60.26454174462785 + BASE_OFFSET.x, 5.36286264691225, 1.7489714009895612 + zShift + BASE_OFFSET.z, 1,
    ]);
    expect(inside.modelScaleAxes).toBeUndefined();
    expect(inside.castShadow).toBe(false);
    expect(inside.receiveShadow).toBe(false);
    expect(inside.position.x).toBeCloseTo(-60.26431129148297 + BASE_OFFSET.x, 9);
    expect(inside.position.y).toBeCloseTo(5.7691000814237885, 9);
    expect(inside.position.z).toBeCloseTo(1.7489019059317368 + zShift + BASE_OFFSET.z, 9);
    expect(inside.size).toEqual({
      x: 0.4030042484191867,
      y: 0.8101639505587697,
      z: 0.3974194084790825,
    });
    expect(inside.collider.position.x).toBeCloseTo(inside.position.x, 9);
    expect(inside.collider.position.y).toBeCloseTo(inside.position.y, 9);
    expect(inside.collider.position.z).toBeCloseTo(inside.position.z, 9);
    expect(inside.collider.size).toEqual(inside.size);
    expect(inside.collider.rotationY).toBe(0);
    expect(inside.position.x).not.toBeCloseTo(-60.573679956802856 + BASE_OFFSET.x, 3);
    expect(inside.position.z).not.toBeCloseTo(2.400000000000001 + zShift + BASE_OFFSET.z, 3);
  }
});

it('places the firing-range switch on the copied Design Mode transform', () => {
  const range = byId('range-switch');
  expect(range.worldMatrix).toEqual([
    -0.01890390105044941, 0, -0.43001702324236873, 0,
    -0.00047052863300871424, 0.4267085033596752, 0.00002068482464422483, 0,
    0.541610301338969, 0.0005983842618258762, -0.023809633086653986, 0,
    7.156230788701467 + BASE_OFFSET.x, 4.896713321975352, -29.141892644990964 + BASE_OFFSET.z, 1,
  ]);
  expect(range.modelScaleAxes).toBeUndefined();
  expect(range.castShadow).toBe(false);
  expect(range.receiveShadow).toBe(false);
  expect(range.position.x).toBeCloseTo(7.153724689155986 + BASE_OFFSET.x, 9);
  expect(range.position.y).toBeCloseTo(5.302948231770886, 9);
  expect(range.position.z).toBeCloseTo(-29.141712912622513 + BASE_OFFSET.z, 9);
  expect(range.size).toEqual({
    x: 0.4173006088299678,
    y: 0.8106042302974492,
    z: 0.41461353075601437,
  });
  expect(range.collider.position.x).toBeCloseTo(range.position.x, 9);
  expect(range.collider.position.y).toBeCloseTo(range.position.y, 9);
  expect(range.collider.position.z).toBeCloseTo(range.position.z, 9);
  expect(range.collider.size).toEqual(range.size);
  expect(range.collider.rotationY).toBe(0);
  // The previous authored footprint is not the current placement.
  expect(range.position.x).not.toBeCloseTo(7.7689275 + BASE_OFFSET.x, 3);
  expect(range.position.z).not.toBeCloseTo(-30.389801249999998 + BASE_OFFSET.z, 3);
});

it('places the fuel tanks on the copied transform and scales them to 5 m tall', () => {
  const tanks = byId('tanks-1');
  const rawHeight = 0.8795548677444458;
  const scale = 5 / rawHeight;
  expect(fortSableModelUrls()).toContain(`${import.meta.env.BASE_URL}models/FortSable/tanks1.glb`);
  expect(tanks.model).toBe('models/FortSable/tanks1.glb');
  expect(tanks.keepScale).toBe(true);
  expect(tanks.modelScale).toBeCloseTo(scale, 9);
  expect(tanks.size.y).toBeCloseTo(5, 9);
  expect(tanks.size.x).toBeCloseTo(1.8677664995193481 * scale, 9);
  expect(tanks.size.z).toBeCloseTo(1.9001750946044922 * scale, 9);
  expect(tanks.worldMatrix).toEqual([
    scale, 0, 0, 0,
    0, scale, 0, 0,
    0, 0, scale, 0,
    -1.3843174111715904 + BASE_OFFSET.x, 4, 35.36884231520428 + BASE_OFFSET.z, 1,
  ]);
  expect(tanks.position.x).toBeCloseTo(-1.3843174111715904 + -0.001047372817993164 * scale + BASE_OFFSET.x, 9);
  expect(tanks.position.z).toBeCloseTo(35.36884231520428 + 0.0005636811256408691 * scale + BASE_OFFSET.z, 9);
  expect(tanks.position.y - tanks.size.y / 2).toBeCloseTo(4, 9);
  expect(tanks.castShadow).toBe(false);
  expect(tanks.receiveShadow).toBe(false);
  expect(tanks.orientedColliderMesh).toBe('model');
});

it('scales the satellite dish uniformly to 15 m without moving its base', () => {
  const dish = byId('satellite-dish');
  expect(fortSableModelUrls()).toContain(`${import.meta.env.BASE_URL}models/FortSable/sat1.glb`);
  expect(dish.keepScale).toBe(true);
  expect(dish.size.y).toBe(15);
  expect(dish.size.x / dish.modelScale).toBeCloseTo(1.24294209, 8);
  expect(dish.size.y / dish.modelScale).toBeCloseTo(1.15728295, 8);
  expect(dish.size.z / dish.modelScale).toBeCloseTo(1.90167129, 8);
  expect(dish.position.x).toBeCloseTo(84.9 + BASE_OFFSET.x, 9);
  expect(dish.position.y - dish.size.y / 2).toBeCloseTo(3.9, 9);
  expect(dish.position.z).toBeCloseTo(92.4 + BASE_OFFSET.z, 9);
});

it('lists the satellite dish as Satellite Array for discovery and map labels', () => {
  expect(discoverablePlaces().find(({ id }) => id === 'satellite-dish')?.label).toBe('Satellite Array');
});

it('scales the Control Tower uniformly to 15 m without changing its base or rotation', () => {
  const control = byId('control-1');
  expect(fortSableModelUrls()).toContain(`${import.meta.env.BASE_URL}models/FortSable/control1.glb`);
  expect(discoverablePlaces().find(({ id }) => id === control.id)?.label).toBe('Control Tower');
  expect(control.keepScale).toBe(true);
  expect(control.meshCollider).toBe(true);
  expect(control.size.y).toBe(15);
  expect(control.size.x / control.modelScale).toBeCloseTo(1.80808902, 8);
  expect(control.size.z / control.modelScale).toBeCloseTo(1.11501431, 8);
  expect(control.position.x).toBeCloseTo(74.3 + BASE_OFFSET.x, 9);
  expect(control.position.z).toBeCloseTo(-10.7 + BASE_OFFSET.z, 9);
  expect(control.rotationY).toBe(Math.PI / 2);
  expect(control.position.y - control.size.y / 2).toBe(COMPOUND.elevation);
  expect(byId('control-1-foundation')).toBeUndefined();
});

it('fits solid colliders from mesh for buildings that used oversized layout boxes', () => {
  for (const id of [
    'hq', 'armoury', 'bunker-01', 'bunker-02', 'mess',
    'control-1', 'satellite-dish', 'checkpoint-gate',
    'tower-nw', 'tower-ne', 'tower-sw', 'tower-se',
  ]) {
    expect(byId(id).meshCollider, id).toBe(true);
    expect(byId(id).collider ?? null, id).toBeNull();
  }
  expect(byId('hq').colliderInset).toEqual({ x: 0.88, y: 0.96, z: 0.7 });
});

describe('Fort Sable guard towers', () => {
  it('keeps the complete tower footprints inside the fence', () => {
    const fenceHalf = FENCE_DEPTH * LAYOUT_SCALE / 2;
    for (const id of ['tower-nw', 'tower-ne', 'tower-sw', 'tower-se', 'tower-fallen']) {
      const record = byId(id);
      const box = footprint(record);
      expect(box.minX, id).toBeGreaterThan(COMPOUND.minX + fenceHalf);
      expect(box.minZ, id).toBeGreaterThan(COMPOUND.minZ + fenceHalf);
      expect(box.maxX, id).toBeLessThan(COMPOUND.maxX - fenceHalf);
      expect(box.maxZ, id).toBeLessThan(COMPOUND.maxZ - fenceHalf);
      expect(record.position.y - record.size.y / 2, id).toBeCloseTo(COMPOUND.elevation, 6);
    }
  });

  it('keeps both southwest tower models separate and leans tower3 against tower2', () => {
    const tower = byId('tower-sw');
    const leaning = byId('tower-fallen');
    expect(tower.model).toBe('models/FortSable/tower2.glb');
    expect(leaning.model).toBe('models/FortSable/tower3.glb');
    expect(tower.rotationY).toBe(0);
    expect(leaning.rotationZ).toBeCloseTo(-52 * Math.PI / 180, 9);
    expect(leaning.modelScale).toBe(tower.modelScale);
    expect(leaning.position.x).toBeGreaterThan(tower.position.x);
    expect(footprint(leaning).minX).toBeLessThan(footprint(tower).maxX);
    expect(leaning.orientedColliderMesh).toBe('tripo_part_0');
    const gate = byId('main-gate');
    expect(gate.position.x - 6).toBeGreaterThan(footprint(leaning).maxX + 2);
    expect(byId('east-gate').position.x).toBeCloseTo(COMPOUND.maxX, 6);
  });
});

describe('Fort Sable hangar row', () => {
  it('uses one Hangers map label that covers all three buildings', () => {
    const places = buildLocationCatalog().filter(({ id }) => id.startsWith('hangar'));
    expect(places).toEqual([expect.objectContaining({ id: 'hangar', label: 'Hangers', category: 'military' })]);
    const [{ x, z, hx, hz }] = places;
    for (const { id } of HANGARS) {
      const bounds = footprint(byId(id));
      expect(bounds.minX).toBeCloseTo(x - hx, 9);
      expect(bounds.maxX).toBeCloseTo(x + hx, 9);
      expect(bounds.minZ).toBeGreaterThanOrEqual(z - hz - 1e-9);
      expect(bounds.maxZ).toBeLessThanOrEqual(z + hz + 1e-9);
    }
  });

  it('centres a blended terrain pad under each hangar at ground level', () => {
    for (const { id } of HANGARS) {
      const { position, size } = byId(id);
      const pad = compoundFinish.circles.find((patch) => patch.id === id);
      expect(pad.x).toBeCloseTo(position.x, 6);
      expect(pad.z).toBeCloseTo(position.z, 6);
      expect(pad.radius).toBeGreaterThan(Math.hypot(size.x, size.z) / 2);
      expect(position.y - size.y / 2).toBe(COMPOUND.elevation);
    }
  });

  it('keeps the original and places two matching bays with clear vehicle approaches', () => {
    const hangars = HANGARS.map(({ id }) => byId(id));
    const original = hangars[0];
    expect(original.position.x).toBe(-66.75 + BASE_OFFSET.x);
    expect(original.position.z).toBe(-4.5 + BASE_OFFSET.z);
    expect(byId('transmitter')).toBeUndefined();
    expect(byId('spur-hangar-02').position.z).toBe(hangars[1].position.z);
    const solids = PLACEMENTS.filter(({ solid, type }) => solid && type !== 'fence');
    let previous;
    for (const hangar of hangars) {
      expect(hangar.model).toBe(original.model);
      expect(hangar.size).toEqual(original.size);
      expect(hangar.rotationY).toBe(Math.PI / 2);
      expect(hangar.position.x).toBe(original.position.x);
      const bounds = footprint(hangar);
      if (previous) expect(bounds.minZ - previous.maxZ).toBeGreaterThanOrEqual(4.99);
      previous = bounds;
      for (const object of solids) {
        if (object === hangar) continue;
        const other = footprint(object);
        const intersectsApproach = other.minX < bounds.maxX + 8 && other.maxX > bounds.maxX - 2
          && other.minZ < hangar.position.z + 4 && other.maxZ > hangar.position.z - 4;
        expect(intersectsApproach, `${hangar.id}: ${object.id}`).toBe(false);
      }
    }
  });
});

describe('Fort Sable barracks and hospitals', () => {
  it('places three Baracks along the east road with clear spurs and separate discovery IDs', () => {
    const row = ['barracks', 'barracks-02', 'barracks-03'].map(byId);
    const places = buildLocationCatalog().filter(({ label }) => label === 'Baracks');
    expect(places.map(({ id }) => id)).toEqual(row.map(({ id }) => id));
    expect(places.every(({ category }) => category === 'military')).toBe(true);
    const [original] = row;
    for (const [i, building] of row.entries()) {
      expect(building.model).toBe(original.model);
      expect(building.size).toEqual(original.size);
      expect(building.position.x).toBe(original.position.x);
      expect(building.rotationY).toBe(Math.PI / 2);
      expect(building.meshCollider).toBe(true);
      if (i === 0) continue;

      expect(footprint(building).minZ - footprint(row[i - 1]).maxZ).toBeCloseTo(1, 8);
      const spur = byId(`spur-${building.id}`);
      expect(spur.position.z).toBe(building.position.z);
      expect(footprint(spur).maxX).toBeGreaterThan(footprint(building).minX);
      const paint = compoundFinish.roadStitches.find(({ from }) => Math.abs(from.z - spur.position.z) < 1e-6);
      expect(paint.to.x).toBeCloseTo(footprint(spur).maxX, 8);
      expect(paint.width).toBe(spur.size.z);
      expect(footprint(building).maxZ).toBeLessThan(footprint(byId('spur-armoury')).minZ);
    }
  });

  it('places two Hospitals around the same apron with perpendicular entrances', () => {
    const [original, addition] = ['medical', 'medical-02'].map(byId);
    const places = buildLocationCatalog().filter(({ label }) => label === 'Hospital');
    expect(places.map(({ id }) => id)).toEqual([original.id, addition.id]);
    expect(places.every(({ category }) => category === 'medical')).toBe(true);
    expect(addition.model).toBe(original.model);
    expect(addition.size).toEqual(original.size);
    expect(addition.meshCollider).toBe(true);
    expect(addition.rotationY - original.rotationY).toBe(Math.PI / 2);
    const apron = byId('medical-apron');
    expect(addition.position.z).toBe(apron.position.z);
    expect(footprint(addition).maxX).toBeGreaterThan(footprint(apron).minX);
    expect(footprint(addition).maxX).toBeLessThan(footprint(original).minX);
    expect(footprint(original).maxZ).toBeGreaterThan(footprint(apron).minZ);
  });

  it('aligns the new soft terrain pads with each building on the compound floor', () => {
    for (const id of ['barracks-02', 'barracks-03', 'medical-02']) {
      const { position, size } = byId(id);
      const pad = compoundFinish.circles.find((patch) => patch.id === id);
      expect(pad.x).toBeCloseTo(position.x, 6);
      expect(pad.z).toBeCloseTo(position.z, 6);
      expect(position.y - size.y / 2).toBe(COMPOUND.elevation);
    }
  });
});

it('keeps the compound 210 m across and buildings fixed relative to its centre', () => {
  expect(COMPOUND.maxX - COMPOUND.minX).toBeCloseTo(210, 6);
  expect(COMPOUND.maxZ - COMPOUND.minZ).toBeCloseTo(210, 6);
  const cx = (COMPOUND.minX + COMPOUND.maxX) / 2;
  const cz = (COMPOUND.minZ + COMPOUND.maxZ) / 2;
  const expected = [
    ['hq', 0, 51.562831, 0, 24.5483, 11.5009],
    ['hangar', -66.75, -4.5, 1.570796, 20.269, 14.1695],
    ['hangar-02', -66.75, 25.600884, 1.570796, 20.269, 14.1695],
    ['hangar-03', -66.75, 50.86991, 1.570796, 20.269, 14.1695],
    ['armoury', 70.284247, 58.5, -1.570796, 14.8357, 14.8402],
    ['barracks', 49.662295, 3.124551, 1.570796, 20.4381, 10.4328],
    ['barracks-02', 49.662295, 24.562666, 1.570796, 20.4381, 10.4328],
    ['barracks-03', 49.662295, 46.000782, 1.570796, 20.4381, 10.4328],
    ['medical', -66, -43.466454, 0, 12.7796, 7.9105],
    ['medical-02', -78.955272, -30.75, 1.570796, 12.7796, 7.9105],
    ['helipad', 54, -58.5, 0, 28.1844, 31.5],
    ['mess', -41.6, 69.6, 1.570796, 19.586, 15.7554],
    ['bunker-01', 19.511722, 51.562831, 3.141593, 7.4829, 8.1906],
    ['bunker-02', 16.5, -79.535741, -1.570796, 7.4829, 8.1906],
    ['generator', -4.5, 65.55, 0, 2.205, 4.9878],
    ['tower-nw', -102.75, 102.75, 0, 3.6, 3.6],
    ['tower-ne', 102.75, 102.75, 0, 3.6, 3.6],
  ];
  for (const [id, x, z, yaw, sizeX, sizeZ] of expected) {
    const record = byId(id);
    expect(record, id).toBeDefined();
    expect(record.position.x - cx, id).toBeCloseTo(x, 4);
    expect(record.position.z - cz, id).toBeCloseTo(z, 4);
    expect(record.rotationY ?? 0, id).toBeCloseTo(yaw, 5);
    expect(record.size.x, id).toBeCloseTo(sizeX, 3);
    expect(record.size.z, id).toBeCloseTo(sizeZ, 3);
  }
});

it('places two matching generators beside the original on aligned soil pads', () => {
  const original = byId('generator');
  expect(original.position.x).toBe(-4.5 + BASE_OFFSET.x);
  expect(original.position.z).toBeCloseTo(65.55 + BASE_OFFSET.z, 8);
  const hq = footprint(byId('hq'));
  for (const [suffix, offset] of [['-02', -4.5], ['-03', 4.5]]) {
    const generator = byId(`generator${suffix}`);
    const pad = byId(`gen-pad${suffix}`);
    const texture = compoundFinish.circles.find(({ id }) => id === generator.id);
    expect(generator).toMatchObject({
      model: original.model, size: original.size, keepScale: true, modelScaleAxes: original.modelScaleAxes,
      worldMatrix: expect.any(Array), castShadow: false, receiveShadow: false,
      solid: true, material: 'metal', rotationY: original.rotationY,
    });
    expect(generator.position).toEqual({ ...original.position, x: original.position.x + offset });
    expect(pad.position.x).toBe(generator.position.x);
    expect(pad.position.z).toBe(generator.position.z);
    expect(texture.x).toBeCloseTo(generator.position.x, 8);
    expect(texture.z).toBeCloseTo(generator.position.z, 8);
    expect(footprint(generator).minZ).toBeGreaterThan(hq.maxZ);
    expect(Math.abs(offset) - generator.size.x).toBeGreaterThan(0);
  }
});

it('encloses the generator array with the base fence and lays two panels on the ground', () => {
  const base = byId('fence-n');
  const yard = ['gen-fence-n', 'gen-fence-e', 'gen-fence-s', 'gen-fence-w'].map(byId);
  expect(yard.every(Boolean)).toBe(true);
  for (const record of yard) {
    expect(record).toMatchObject({ type: 'fence', model: base.model, yard: 'generator', solid: true });
  }
  const pads = ['gen-pad', 'gen-pad-02', 'gen-pad-03'].map((id) => footprint(byId(id)));
  const machines = ['generator', 'generator-02', 'generator-03'].map((id) => footprint(byId(id)));
  const west = footprint(byId('gen-fence-w'));
  const east = footprint(byId('gen-fence-e'));
  const south = footprint(byId('gen-fence-s'));
  const north = footprint(byId('gen-fence-n'));
  for (const box of [...pads, ...machines]) {
    expect(box.minX).toBeGreaterThan(west.maxX);
    expect(box.maxX).toBeLessThan(east.minX);
    expect(box.minZ).toBeGreaterThan(south.maxZ);
    expect(box.maxZ).toBeLessThan(north.minZ);
  }
  expect(south.minZ).toBeGreaterThan(footprint(byId('hq')).maxZ);
  expect(yard.reduce((count, record) => count + (record.groundPanels?.length ?? 0), 0)).toBe(2);
  expect(byId('gen-fence-s').groundPanels).toEqual([0, 1]);
});

it('lists all three generators as one Generator Array covering their pads', () => {
  const places = buildLocationCatalog().filter(({ id }) => id === 'generator' || id.startsWith('generator-'));
  expect(places).toEqual([expect.objectContaining({
    id: 'generator', label: 'Generator Array', category: 'fuel', description: 'Base generator array.',
  })]);
  const [{ x, z, hx, hz }] = places;
  for (const id of ['gen-pad', 'gen-pad-02', 'gen-pad-03']) {
    const pad = footprint(byId(id));
    expect(pad.minX).toBeGreaterThanOrEqual(x - hx);
    expect(pad.maxX).toBeLessThanOrEqual(x + hx);
    expect(pad.minZ).toBeGreaterThanOrEqual(z - hz);
    expect(pad.maxZ).toBeLessThanOrEqual(z + hz);
  }
});
