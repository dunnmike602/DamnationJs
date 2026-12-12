const WHEEL_NAMES = ['WHEEL_FL', 'WHEEL_FR', 'WHEEL_ML', 'WHEEL_MR', 'WHEEL_RL', 'WHEEL_RR'];
const HUB_NAMES = { WHEEL_FL: 'HUB_FL', WHEEL_FR: 'HUB_FR' };

function findNamed(root, name) {
  const want = String(name).trim();
  let found = root.getObjectByName(name) || root.getObjectByName(want);
  if (found) return found;
  root.traverse((child) => {
    if (found) return;
    if (child.name && child.name.trim() === want) found = child;
  });
  return found;
}

export class Wheels {
  constructor(model, scale) {
    this.scale = scale;
    model.updateMatrixWorld(true);
    this.wheels = WHEEL_NAMES.map((name) => {
      const node = findNamed(model, name);
      if (!node) {
        throw new Error(`Truck model is missing ${name}.`);
      }
      const hubName = HUB_NAMES[name];
      if (hubName) {
        const hub = findNamed(model, hubName);
        // Hubs are optional on TITAN840 (steering rotates the wheel node directly).
        if (hub) node.attach(hub);
      }
      return { node, baseY: node.position.y };
    });
  }

  update(physics) {
    this.wheels.forEach((wheel, index) => {
      const compression = (physics.suspension[index] - physics.restLength) / this.scale;
      wheel.node.position.y = wheel.baseY - compression;
      wheel.node.rotation.order = 'YXZ';
      wheel.node.rotation.y = index < 2 ? physics.wheelSteer[index] : 0;
      wheel.node.rotation.x = physics.spin[index];
      wheel.node.rotation.z = 0;
    });
  }
}

export { WHEEL_NAMES };
