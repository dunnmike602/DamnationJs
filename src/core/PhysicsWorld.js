const FIXED_DT = 1 / 60;

export class PhysicsWorld {
  constructor(RAPIER) {
    if (!RAPIER?.World) {
      throw new Error('Rapier failed to load.');
    }

    this.RAPIER = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = FIXED_DT;
    this.world.numSolverIterations = 8;
  }

  step() {
    this.world.step();
  }
}

export { FIXED_DT };
