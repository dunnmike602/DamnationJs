import { Terrain } from '../environment/Terrain.js';
import { Roads } from '../environment/Roads.js';
import { Buildings } from '../environment/Buildings.js';
import { Props } from '../environment/Props.js';
import { Weather } from '../environment/Weather.js';

export class World {
  constructor(physics, scene) {
    this.scene = scene;
    this.terrain = new Terrain(physics);
    this.roads = new Roads(physics);
    this.buildings = new Buildings(physics);
    this.props = new Props(physics);
    this.weather = new Weather();

    scene.add(this.terrain.mesh, this.roads.group, this.buildings.group, this.props.group);
    this.weather.apply(scene);
  }

  update(dt, focus, camera) {
    this.weather.update(dt, focus, camera);
  }
}
