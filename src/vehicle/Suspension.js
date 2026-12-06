export const CHASSIS = {
  halfWidth: 1.15,
  halfHeight: 1,
  halfLength: 3.25,
  centerOffsetY: 0.12,
  density: 145,
  friction: 0.55,
  linearDamping: 0.05,
  angularDamping: 0.7,
};

export const WHEELS = {
  radius: 0.5,
  width: 0.36,
  connectionY: -0.38,
  restLength: 0.4,
  maxTravel: 0.24,
  track: 1.22,
  axles: [2.2, -0.05, -2.25],
  stiffness: 52,
  compression: 2.8,
  relaxation: 3.6,
  maxForce: 32000,
  frictionSlip: 2.6,
  sideFriction: 1.2,
  handbrakeSlip: 0.55,
};

export const SPAWN = { x: 0, y: 2.1, z: 0 };

export const WHEEL_LAYOUT = WHEELS.axles.flatMap((z) => [
  { x: -WHEELS.track, y: WHEELS.connectionY, z },
  { x: WHEELS.track, y: WHEELS.connectionY, z },
]);
