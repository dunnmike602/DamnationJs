import { describe, it, expect } from 'vitest';
import { ExplorationGrid } from '../ExplorationGrid.js';

describe('ExplorationGrid', () => {
  it('reveals cells inside the radius and keeps others dark', () => {
    const grid = new ExplorationGrid({ minX: -40, maxX: 40, minZ: -40, maxZ: 40 }, 8);
    grid.revealAt(0, 0, 12);
    expect(grid.stateAt(0, 0)).toBe(1);
    expect(grid.isRevealed(0, 0)).toBe(true);
    expect(grid.stateAt(36, 36)).toBe(0);
  });

  it('marks currently visible separately from explored', () => {
    const grid = new ExplorationGrid({ minX: -40, maxX: 40, minZ: -40, maxZ: 40 }, 8);
    grid.revealAt(0, 0, 28);
    grid.refreshVisible(0, 0, 10);
    expect(grid.stateAt(0, 0)).toBe(2);
    expect(grid.stateAt(20, 0)).toBe(1);
  });

  it('round-trips explored bits through JSON', () => {
    const grid = new ExplorationGrid({ minX: -40, maxX: 40, minZ: -40, maxZ: 40 }, 8);
    grid.revealAt(8, -8, 16);
    const blob = grid.toJSON();
    const other = new ExplorationGrid({ minX: -40, maxX: 40, minZ: -40, maxZ: 40 }, 8);
    expect(other.fromJSON(blob)).toBe(true);
    expect(other.isRevealed(8, -8)).toBe(true);
    expect(other.isRevealed(36, 36)).toBe(false);
  });
});
