import { Combatant } from './Combatant.js';

/** Stub truck combatant type sharing the common weapon ownership pattern. */
export class NpcTruck extends Combatant {
  constructor(name = 'NPC Truck') {
    super(name, { kind: 'npc-truck' });
  }
}
