const WHEEL_NAMES = ['WHEEL_FL', 'WHEEL_FR', 'WHEEL_ML', 'WHEEL_MR', 'WHEEL_RL', 'WHEEL_RR'];
const HUB_NAMES = { WHEEL_FL: 'HUB_FL', WHEEL_FR: 'HUB_FR' };

export class Wheels {
  constructor(model, scale) {
    this.scale = scale;
    model.updateMatrixWorld(true);
    this.wheels = WHEEL_NAMES.map((name) => {
      const node = model.getObjectByName(name);
      if (!node) {
        throw new Error(`Truck model is missing ${name}.`);
      }
      const hubName = HUB_NAMES[name];
      if (hubName) {
        const hub = model.getObjectByName(hubName);
        if (!hub) throw new Error(`Truck model is missing ${hubName}.`);
        node.attach(hub);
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
