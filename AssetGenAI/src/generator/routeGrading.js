import { smoothstep } from './roadProfile.js';

// Grade only the optional outer route corridors. Keep their XZ survey, the
// compound, and the original main road and wash unchanged.
export function prepareRouteGrading(terrain, network, settings) {
  const { maxGrade, shoulder } = settings;
  if (!Number.isFinite(maxGrade) || maxGrade <= 0 || !Number.isFinite(shoulder) || shoulder < 4) {
    throw new Error('Invalid outer road grade settings.');
  }
  const routes = network.filter(({ spec }) => !spec.allowCompound);
  const cells = new Map(), tile = 14;
  const bucket = (v) => Math.floor(v / tile);
  const key = (x, z) => `${x},${z}`;
  const baseHeight = terrain.elevationAt;
  const { road } = terrain;

  function grade(x, z, y) {
    const candidates = cells.get(key(bucket(x), bucket(z)));
    if (!candidates || terrain.baseDistance(x, z) <= 0) return y;
    const mainWeight = road && road.alongAt(x, z) >= 0 && road.alongAt(x, z) <= road.length
      ? smoothstep(road.half + 0.6, road.half + 4.5, Math.abs(road.acrossAt(x, z))) : 1;
    if (mainWeight < 1e-8) return y;
    const nearest = new Map();
    for (const { id, half, a, b, xDelta, zDelta, inverseLength2 } of candidates) {
      const progress = ((x - a.x) * xDelta + (z - a.z) * zDelta) * inverseLength2;
      const t = Math.max(0, Math.min(1, progress));
      const d = Math.hypot(x - a.x - t * xDelta, z - a.z - t * zDelta);
      if (d >= half + shoulder || d >= (nearest.get(id)?.d ?? Infinity)) continue;
      nearest.set(id, { d, y: a.y + t * (b.y - a.y), half });
    }
    let mix = 0, target = 0, amount = 0;
    for (const profile of nearest.values()) {
      const f = 1 - smoothstep(profile.half + 0.85, profile.half + shoulder, profile.d);
      const w = f ** 3 / (0.65 + profile.d) ** 2;
      amount = Math.max(amount, f);
      mix += w;
      target += w * profile.y;
    }
    return (mix > 0) ? y + (target / mix - y) * amount * mainWeight : y;
  }

  for (const { spec, rows } of routes) {
    const guide = rows.filter((_, i) => i % 4 === 0 || i === rows.length - 1);
    const heights = guide.map(({ x, z }) => baseHeight(x, z));
    const anchor = (p) => grade(p.x, p.z, baseHeight(p.x, p.z));
    const first = anchor(guide[0]);
    const adjusted = guide.map((node) => {
      let sum = 0, weight = 0;
      for (let j = 0; j < guide.length; j++) {
        const d = Math.abs(node.along - guide[j].along);
        if (d >= 23) continue;
        const w = (1 - (d / 23) ** 2) ** 2;
        sum += w * heights[j];
        weight += w;
      }
      return first + (sum / weight - first) * smoothstep(0, 20, node.along);
    });
    for (let i = 0; i < guide.length; i++) {
      const node = guide[i];
      const run = Math.max(0, node.along - (spec.join === 'main-road' ? 6.5 : 0));
      const low = first - maxGrade * run, high = first + maxGrade * run;
      let upper = Infinity, lower = -Infinity;
      for (let j = 0; j < guide.length; j++) {
        const d = Math.abs(node.along - guide[j].along) * maxGrade;
        upper = Math.min(upper, adjusted[j] + d);
        lower = Math.max(lower, adjusted[j] - d);
      }
      guide[i] = { ...node, y: Math.min(high, Math.max(low, (lower + upper) / 2)) };
    }
    const radius = spec.width / 2 + shoulder;
    for (let i = 1; i < guide.length; i++) {
      const a = guide[i - 1], b = guide[i], xDelta = b.x - a.x, zDelta = b.z - a.z;
      const record = { id: spec.id, half: spec.width / 2, a, b,
        xDelta, zDelta, inverseLength2: 1 / (xDelta * xDelta + zDelta * zDelta) };
      for (let z = bucket(Math.min(a.z, b.z) - radius); z <= bucket(Math.max(a.z, b.z) + radius); z++) {
        for (let x = bucket(Math.min(a.x, b.x) - radius); x <= bucket(Math.max(a.x, b.x) + radius); x++) {
          const index = key(x, z);
          if (!cells.has(index)) cells.set(index, []);
          cells.get(index).push(record);
        }
      }
    }
  }
  return grade;
}

export function measureRouteGrades(network, sample) {
  const grades = {};
  for (const { spec, rows } of network) {
    if (spec.allowCompound) continue;
    let max = 0;
    for (let i = 4; i < rows.length; i++) {
      const a = rows[i - 4], b = rows[i];
      max = Math.max(max, Math.abs(sample(a.x, a.z) - sample(b.x, b.z)) / (b.along - a.along));
    }
    grades[spec.id] = max;
  }
  return grades;
}
