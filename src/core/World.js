import { Terrain } from '../environment/Terrain.js';
import { Weather } from '../environment/Weather.js';

export class World {
  constructor(physics, scene) {
    this.scene = scene;
    this.terrain = new Terrain(physics);
    this.weather = new Weather();

    scene.add(this.terrain.mesh);
    this.weather.apply(scene);
  }

  update(dt, focus, camera) {
    this.weather.update(dt, focus, camera);
  }
}
