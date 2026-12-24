import * as THREE from 'three';
import { GROUND_GROUPS } from '../world/CollisionProtocol.js';
import { distanceToRegion } from '../world/regionStreamer.js';
import { coarseGround, pieceCollision, pieceGeometry, splitAxis } from './groundPieces.js';

/** Pieces along each side of a built square. One piece is about 83 m across. */
const PIECES = 12;
/** Coarse cells along each side of a piece: about 10 m each. */
const COARSE_CELLS = 8;

/**
 * Ground of one built square. The full ground is made in pieces, nearest first. A coarse
 * version covers every piece whose full version is not there.
 * `solid` (collision) and `detail` (full look) are asked for separately: a parked truck
 * needs solid ground even when nobody is near enough to see it.
 */
export class GroundTile {
  /**
   * @param {object} options
   * @param {string} options.name
   * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} options.region
   * @param {number[]} options.xs
   * @param {number[]} options.zs
   * @param {THREE.Material} options.material
   * @param {{ RAPIER: object, world: object }} options.physics
   * @param {object} options.body
   * @param {(x: number, z: number) => number} options.heightAt
   * @param {(geometry: THREE.BufferGeometry) => void} options.finishGeometry
   *   Adds the attributes that the material needs.
   */
  constructor({ name, region, xs, zs, material, physics, body, heightAt, finishGeometry }) {
    Object.assign(this, { name, region, xs, zs, material, physics, body, heightAt, finishGeometry });
    this.solid = false;
    this.detail = false;
    /** Holds the full pieces. */
    this.group = new THREE.Group();
    this.group.name = name;
    this.coarse = null;
    this.coarseMesh = null;
    this.coarseJob = null;
    this.colRanges = splitAxis(xs, PIECES);
    this.rowRanges = splitAxis(zs, PIECES);
    this.pieces = [];
    for (const colRange of this.colRanges) {
      for (const rowRange of this.rowRanges) {
        this.pieces.push({
          number: this.pieces.length,
          colRange,
          rowRange,
          minX: xs[colRange.from],
          maxX: xs[colRange.to],
          minZ: zs[rowRange.from],
          maxZ: zs[rowRange.to],
          mesh: null,
          collider: null,
        });
      }
    }
  }

  /** @param {THREE.Object3D} root */
  addTo(root) {
    this.root = root;
    root.add(this.group);
  }

  buildSolid(piece) {
    const { RAPIER, world } = this.physics;
    const { positions, indices } = pieceCollision(this.xs, this.zs, piece.colRange, piece.rowRange, this.heightAt);
    piece.collider = world.createCollider(
      RAPIER.ColliderDesc.trimesh(positions, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(1.05)
        .setRestitution(0)
        .setCollisionGroups(GROUND_GROUPS)
        .setSolverGroups(GROUND_GROUPS),
      this.body,
    );
  }

  buildDetail(piece) {
    const geometry = pieceGeometry(this.xs, this.zs, piece.colRange, piece.rowRange, this.heightAt, this.region);
    this.finishGeometry(geometry);
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.name = this.name;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    piece.mesh = mesh;
    this.group.add(mesh);
    this.coarse?.setPiece(piece.number, false);
    this.syncCoarse();
  }

  /** Ask for full detail or give it up. The coarse ground takes over at once. */
  setDetail(on) {
    if (this.detail === on) return;
    this.detail = on;
    this.group.visible = on;
    for (const piece of this.pieces) this.coarse?.setPiece(piece.number, !(on && piece.mesh));
    this.syncCoarse();
  }

  syncCoarse() {
    if (this.coarseMesh) this.coarseMesh.visible = this.coarse.anyShown;
  }

  /** Work on the coarse ground until `outOfTime` says stop. Returns true when it is finished. */
  buildCoarse(outOfTime) {
    if (this.coarse) return true;
    this.coarseJob ??= coarseGround(
      this.xs, this.zs, this.colRanges, this.rowRanges, COARSE_CELLS, COARSE_CELLS, this.heightAt, this.region,
    );
    while (!outOfTime()) {
      const step = this.coarseJob.next();
      if (!step.done) continue;
      this.coarse = step.value;
      this.coarseJob = null;
      this.finishGeometry(this.coarse.geometry);
      this.coarseMesh = new THREE.Mesh(this.coarse.geometry, this.material);
      this.coarseMesh.name = `${this.name}-far`;
      this.coarseMesh.receiveShadow = true;
      this.coarseMesh.userData.designIgnore = true;
      for (const piece of this.pieces) this.coarse.setPiece(piece.number, !(this.detail && piece.mesh));
      this.syncCoarse();
      this.root.add(this.coarseMesh);
      return true;
    }
    return false;
  }

  dropCoarse() {
    this.coarseJob = null;
    if (!this.coarse) return;
    this.coarseMesh.removeFromParent();
    this.coarse.dispose();
    this.coarse = null;
    this.coarseMesh = null;
  }

  /** True when a piece still has something to build or to give up. */
  pending(piece) {
    return this.solid !== !!piece.collider || this.detail !== !!piece.mesh;
  }

  /**
   * One step for a piece. Collision comes first because things stand on it.
   * @returns {'solid' | 'detail'} What changed.
   */
  stepPiece(piece) {
    if (this.solid && !piece.collider) {
      this.buildSolid(piece);
      return 'solid';
    }
    if (this.detail && !piece.mesh) {
      this.buildDetail(piece);
      return 'detail';
    }
    if (!this.detail && piece.mesh) {
      piece.mesh.removeFromParent();
      piece.mesh.geometry.dispose();
      piece.mesh = null;
      return 'detail';
    }
    this.physics.world.removeCollider(piece.collider, true);
    piece.collider = null;
    return 'solid';
  }

  /** True when every piece within `reach` metres of a point has collision. */
  solidAt(x, z, reach = 0) {
    return this.pieces.every((piece) => piece.collider || distanceToRegion(x, z, piece) > reach);
  }

  get colliders() {
    return this.pieces.map((piece) => piece.collider).filter(Boolean);
  }

  dispose() {
    for (const piece of this.pieces) {
      piece.mesh?.geometry.dispose();
      piece.mesh = null;
    }
    this.group.clear();
    this.group.removeFromParent();
    this.dropCoarse();
  }
}
