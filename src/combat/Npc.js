import { Combatant } from './Combatant.js';

/** Stub combatant type sharing the common weapon ownership pattern. */
export class Npc extends Combatant {
  constructor(name = 'NPC') {
    super(name, { kind: 'npc' });
  }
}
