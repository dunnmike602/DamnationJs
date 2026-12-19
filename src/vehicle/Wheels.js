import { MathUtils } from 'three';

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

  update(physics, alpha = 1) {
    this.wheels.forEach((wheel, index) => {
      const suspension = MathUtils.lerp(physics.prevSuspension[index], physics.suspension[index], alpha);
      // Rapier reports accumulated rotation. Do not wrap it before interpolation.
      const spin = MathUtils.lerp(physics.prevSpin[index], physics.spin[index], alpha);
      const steer = index < 2 ? MathUtils.lerp(physics.prevWheelSteer[index], physics.wheelSteer[index], alpha) : 0;
      wheel.node.position.y = wheel.baseY - (suspension - physics.restLength) / this.scale;
      wheel.node.rotation.set(spin, steer, 0, 'YXZ');
    });
  }
}

export { WHEEL_NAMES };
