import { PLACEHOLDER_VITALS } from './placeholders.js';

/**
 * @param {ParentNode} root
 * @param {{
 *   getCombatant?: () => { selectedWeapon?: object, weapons?: object[] } | null,
 *   getModeLabel?: () => string,
 * }} [hooks]
 */
export function bindCharacterScreen(root, hooks = {}) {
  const vitalsEl = root.querySelector('[data-char-vitals]');
  const loadoutEl = root.querySelector('[data-char-loadout]');
  const modeEl = root.querySelector('[data-char-mode]');
  const noteEl = root.querySelector('[data-char-note]');

  function paint() {
    if (modeEl) {
      modeEl.textContent = typeof hooks.getModeLabel === 'function'
        ? hooks.getModeLabel()
        : 'Operative';
    }

    if (vitalsEl) {
      vitalsEl.replaceChildren();
      for (const vital of Object.values(PLACEHOLDER_VITALS)) {
        const row = document.createElement('div');
        row.className = 'game-ui-vital';
        if (vital.placeholder) row.classList.add('is-placeholder');
        row.innerHTML = `
          <span>${escapeHtml(vital.label)}</span>
          <strong>${escapeHtml(vital.value)}</strong>
        `;
        vitalsEl.append(row);
      }
    }

    if (loadoutEl) {
      loadoutEl.replaceChildren();
      const combatant = typeof hooks.getCombatant === 'function' ? hooks.getCombatant() : null;
      const weapons = combatant?.weapons || (combatant?.selectedWeapon ? [combatant.selectedWeapon] : []);
      if (!weapons.length) {
        const empty = document.createElement('p');
        empty.className = 'game-ui-muted';
        empty.textContent = 'No weapon rack data.';
        loadoutEl.append(empty);
      } else {
        for (const weapon of weapons) {
          const row = document.createElement('div');
          row.className = 'game-ui-loadout-row';
          const name = weapon?.name || weapon?.id || 'Weapon';
          const ammo = Number.isFinite(weapon?.currentAmmo)
            ? `${weapon.currentAmmo}${weapon.startingAmmo != null ? ` / ${weapon.startingAmmo}` : ''}`
            : '—';
          const selected = combatant?.selectedWeapon === weapon;
          row.innerHTML = `
            <span>${escapeHtml(name)}${selected ? ' · selected' : ''}</span>
            <strong>${escapeHtml(String(ammo))}</strong>
          `;
          loadoutEl.append(row);
        }
      }
    }

    if (noteEl) noteEl.hidden = false;
  }

  return {
    show: paint,
    refresh: paint,
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
