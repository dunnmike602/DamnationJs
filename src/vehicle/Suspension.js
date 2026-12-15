export const CHASSIS = {
  halfWidth: 1.15,
  halfHeight: 1,
  halfLength: 3.25,
  centerOffsetY: 0.12,
  density: 145,
  friction: 0.35,
  linearDamping: 0.05,
  angularDamping: 1.15,
};

export const WHEELS = {
  radius: 0.5,
  width: 0.36,
  connectionY: -0.38,
  restLength: 0.4,
  maxTravel: 0.34,
  track: 1.22,
  axles: [2.2, -0.05, -2.25],
  stiffness: 50,
  compression: 3.0,
  relaxation: 3.8,
  maxForce: 40000,
  frictionSlip: 2.75,
  sideFriction: 1.55,
  handbrakeSlip: 0.55,
};

export const SPAWN = { x: 0, y: 2.1, z: 0 };

export const WHEEL_LAYOUT = WHEELS.axles.flatMap((z) => [
  { x: -WHEELS.track, y: WHEELS.connectionY, z },
  { x: WHEELS.track, y: WHEELS.connectionY, z },
]);
