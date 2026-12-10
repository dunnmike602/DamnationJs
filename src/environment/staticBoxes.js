import * as THREE from 'three';

export function addStaticBoxes(physics, parent, material, parts) {
  const { RAPIER, world } = physics;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(parent.position.x, parent.position.y, parent.position.z)
      .setRotation({
        x: parent.quaternion.x,
        y: parent.quaternion.y,
        z: parent.quaternion.z,
        w: parent.quaternion.w,
      }),
  );

  for (const part of parts) {
    const [sx, sy, sz] = part.size;
    const [px, py, pz] = part.pos;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), part.material || material);
    mesh.position.set(px, py, pz);
    if (part.rot) mesh.rotation.set(part.rot[0], part.rot[1], part.rot[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);

    const desc = RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
      .setTranslation(px, py, pz)
      .setFriction(part.friction ?? 0.8)
      .setRestitution(0.02);
    if (part.rot) {
      const quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(...part.rot));
      desc.setRotation({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w });
    }
    world.createCollider(desc, body);
  }
  return body;
}
