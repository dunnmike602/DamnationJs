// Scene provenance and physics links. Producers register these only in Vite development.
const objects = new WeakMap();
const instances = new WeakMap();
const colliderOutlines = new WeakMap();

export function bindDesignObject(object, details) {
  const record = { ...objects.get(object), ...details };
  objects.set(object, record);
  return record;
}

export function designObject(object) {
  return objects.get(object);
}

export function bindDesignInstances(parts, details) {
  const record = { ...details, parts };
  if (record.pivot && parts.length) {
    const first = parts[0];
    const firstMatrix = record.pivot.clone();
    first.mesh.getMatrixAt(first.index, firstMatrix);
    record.pivotFromFirst = firstMatrix.invert().multiply(record.pivot);
  }
  for (const { mesh, index } of parts) {
    let entries = instances.get(mesh);
    if (!entries) instances.set(mesh, entries = new Map());
    entries.set(index, record);
  }
  return record;
}

export function designInstance(mesh, index) {
  return instances.get(mesh)?.get(index);
}

export function markDesignInstancesDeleted(binding) {
  const { mesh, index } = binding.parts[0];
  if (!designInstance(mesh, index)) bindDesignInstances(binding.parts, { deleted: true });
  binding.deleted = true;
}

export function bindDesignColliderOutline(collider, outline) {
  if (collider && outline) colliderOutlines.set(collider, outline);
}

export function designColliderOutline(collider) {
  return colliderOutlines.get(collider);
}

export function bodyColliders(body) {
  const count = body?.numColliders?.() ?? 0;
  return Array.from({ length: count }, (_, i) => body.collider(i)).filter(Boolean);
}

export function captureBodyColliders(bodies) {
  const start = bodies.map((body) => body?.numColliders?.() ?? 0);
  return () => bodies.flatMap((body, i) => {
    const count = body?.numColliders?.() ?? 0;
    return Array.from({ length: Math.max(0, count - start[i]) }, (_, offset) => body.collider(start[i] + offset))
      .filter(Boolean);
  });
}
