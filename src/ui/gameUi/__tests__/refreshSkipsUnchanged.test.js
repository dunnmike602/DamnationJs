import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindInventoryScreen } from '../InventoryScreen.js';
import { bindMissionsScreen } from '../MissionsScreen.js';
import { bindCharacterScreen } from '../CharacterScreen.js';

/** Small stand-in for a DOM element. It counts the rebuilds of its children. */
class FakeElement {
  constructor() {
    this.rebuilds = 0;
    this.children = [];
    this.classList = {
      add() {},
      toggle() {},
    };
    this.hidden = false;
    this.style = {};
    this.textContent = '';
    this.innerHTML = '';
  }

  replaceChildren() {
    this.rebuilds += 1;
    this.children = [];
  }

  append(child) {
    this.children.push(child);
  }

  addEventListener() {}

  setAttribute() {}
}

function fakeRoot(selectors) {
  const elements = new Map(selectors.map((selector) => [selector, new FakeElement()]));
  return {
    elements,
    querySelector: (selector) => elements.get(selector) ?? null,
  };
}

describe('Field Kit screens skip an unchanged refresh', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { createElement: () => new FakeElement() });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('inventory rebuilds only when the items or the selection change', () => {
    const root = fakeRoot(['[data-inv-grid]', '[data-inv-cats]', '[data-inv-detail]']);
    let items = [{ id: 'a', name: 'Water', category: 'Consumables', qty: 2, weightKg: 1 }];
    const screen = bindInventoryScreen(root, { getLiveItems: () => items });
    const grid = root.elements.get('[data-inv-grid]');

    screen.show();
    expect(grid.rebuilds).toBe(1);

    for (let frame = 0; frame < 30; frame += 1) screen.refresh();
    expect(grid.rebuilds).toBe(1);

    items = [{ id: 'a', name: 'Water', category: 'Consumables', qty: 3, weightKg: 1 }];
    screen.refresh();
    expect(grid.rebuilds).toBe(2);

    screen.refresh();
    expect(grid.rebuilds).toBe(2);

    // Opening the tab again always rebuilds.
    screen.show();
    expect(grid.rebuilds).toBe(3);

    screen.cycleCategory(1);
    expect(screen.getCategory()).toBe('Weapons');
    screen.cycleCategory(-1);
    expect(screen.getCategory()).toBe('All');
    screen.cycleCategory(-1);
    expect(screen.getCategory()).toBe('Miscellaneous');
  });

  it('inventory updates the cargo weight when it changes', () => {
    const root = fakeRoot(['[data-inv-grid]', '[data-inv-weight]']);
    let weight = 10;
    const screen = bindInventoryScreen(root, {
      getLiveItems: () => [],
      getCargoWeightKg: () => weight,
      getCargoCapacityKg: () => 100,
    });
    const label = root.elements.get('[data-inv-weight]');
    screen.show();
    expect(label.textContent).toBe('10 kg / 100 kg');
    weight = 40;
    screen.refresh();
    expect(label.textContent).toBe('40 kg / 100 kg');
  });

  it('missions rebuild only when the missions change', () => {
    const root = fakeRoot(['[data-mission-list]', '[data-mission-detail]']);
    let active = { id: 'm1', title: 'Escort', objectives: ['Reach the gate'] };
    const screen = bindMissionsScreen(root, { getActive: () => active, getCompleted: () => [] });
    const list = root.elements.get('[data-mission-list]');

    screen.show();
    expect(list.rebuilds).toBe(1);

    for (let frame = 0; frame < 30; frame += 1) screen.refresh();
    expect(list.rebuilds).toBe(1);

    active = { id: 'm1', title: 'Escort', objectives: ['Reach the gate', 'Return'] };
    screen.refresh();
    expect(list.rebuilds).toBe(2);
  });

  it('character rebuilds only when the loadout changes', () => {
    const root = fakeRoot(['[data-char-vitals]', '[data-char-loadout]', '[data-char-mode]']);
    const weapon = { name: 'Rifle', currentAmmo: 30, startingAmmo: 30 };
    const combatant = { weapons: [weapon], selectedWeapon: weapon };
    const screen = bindCharacterScreen(root, {
      getCombatant: () => combatant,
      getModeLabel: () => 'On foot',
    });
    const loadout = root.elements.get('[data-char-loadout]');

    screen.show();
    expect(loadout.rebuilds).toBe(1);

    for (let frame = 0; frame < 30; frame += 1) screen.refresh();
    expect(loadout.rebuilds).toBe(1);

    weapon.currentAmmo = 29;
    screen.refresh();
    expect(loadout.rebuilds).toBe(2);
  });
});
