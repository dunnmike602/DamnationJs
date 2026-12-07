import * as THREE from 'three';
import { Renderer } from './Renderer.js';
import { PhysicsWorld, FIXED_DT } from './PhysicsWorld.js';
import { Camera } from './Camera.js';
import { Input, NEUTRAL } from './Input.js';
import { World } from './World.js';
import { Truck } from '../vehicle/Truck.js';
import { HUD } from '../ui/HUD.js';
import { Controls } from '../ui/Controls.js';
import { MainMenu } from '../ui/MainMenu.js';

const MAX_STEPS = 5;

export class Game {
  constructor({ container, RAPIER }) {
    if (!container) throw new Error('Missing #game');

    this.container = container;
    this.playing = false;
    this.snapCamera = true;
    this.frame = 0;
    this.accumulator = 0;
    this.lastTime = 0;

    this.renderer = new Renderer(container);
    this.scene = new THREE.Scene();
    this.physics = new PhysicsWorld(RAPIER);
    this.world = new World(this.physics, this.scene);
    this.truck = new Truck(this.physics);
    this.scene.add(this.truck.object);
    this.scene.add(this.truck.tracers);
    this.cameraRig = new Camera(container);
    this.input = new Input();
    this.hud = new HUD();
    this.controls = new Controls(this.input, {
      engine: () => {
        if (this.playing) this.truck.toggleEngine();
      },
      lights: () => {
        if (this.playing) this.truck.toggleHeadlights();
      },
    });
    this.menu = new MainMenu(() => this.play());

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  async ready() {
    await this.truck.load();
    for (let i = 0; i < 140; i += 1) {
      this.truck.physics.step(FIXED_DT, NEUTRAL);
    }
    this.truck.physics.snapInterpolation();
    this.truck.sync(1);
  }

  showMenu() {
    this.menu.show();
    this.hud.hide();
    this.controls.hide();
  }

  play() {
    this.playing = true;
    this.menu.hide();
    this.hud.show();
    this.controls.show();
    this.input.edges.clear();
    this.truck.engineAudio.resume();
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.cameraRig.resize(width, height);
    this.renderer.setSize(width, height);
  }

  start() {
    if (this.frame) return;
    this.lastTime = performance.now();
    const loop = (now) => {
      this.frame = requestAnimationFrame(loop);
      try {
        this.tick(now);
      } catch (error) {
        this.stop(error);
      }
    };
    this.frame = requestAnimationFrame(loop);
  }

  tick(now) {
    let frameDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (!Number.isFinite(frameDt) || frameDt < 0) frameDt = 0;
    if (frameDt > 0.1) frameDt = 0.1;

    if (this.input.consume('KeyL') && this.playing) this.truck.toggleHeadlights();
    if (this.input.consume('KeyI') && this.playing) this.truck.toggleEngine();
    let recenter = false;
    if (this.input.consume('KeyR') && this.playing) {
      this.truck.physics.reset();
      recenter = true;
    }
    if (this.input.consume('KeyC') && this.playing) recenter = true;
    if (this.input.consume('KeyF') && this.playing) this.truck.fire();

    let alpha = 1;
    if (this.playing) {
      this.accumulator += frameDt;
      let steps = 0;
      const input = this.input.read();
      input.engine = this.truck.engineOn;
      while (this.accumulator >= FIXED_DT && steps < MAX_STEPS) {
        this.truck.physics.step(FIXED_DT, input);
        this.accumulator -= FIXED_DT;
        steps += 1;
      }
      if (steps === MAX_STEPS) this.accumulator = 0;
      alpha = FIXED_DT === 0 ? 1 : Math.min(this.accumulator / FIXED_DT, 1);
    } else {
      this.accumulator = 0;
    }

    this.truck.sync(alpha);
    if (this.playing) {
      this.truck.updateEngine(this.input.read());
      this.truck.updateGun(frameDt, this.input);
    }
    if (recenter) {
      this.cameraRig.recenter(this.truck);
      this.snapCamera = true;
    }
    this.world.update(frameDt, this.truck.object.position, this.cameraRig.camera);
    this.cameraRig.follow(this.truck, frameDt, this.snapCamera);
    this.snapCamera = false;
    this.hud.update(this.truck);
    this.controls.update(this.truck);
    this.renderer.render(this.scene, this.cameraRig.camera);
  }

  stop(error) {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.playing = false;
    console.error(error);
    const fault = document.querySelector('#fault');
    if (!fault) return;
    fault.hidden = false;
    fault.textContent = error instanceof Error ? error.message : String(error);
  }
}
