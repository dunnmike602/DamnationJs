import { PLACEHOLDER_AVAILABLE_MISSIONS } from './placeholders.js';

/**
 * @param {ParentNode} root
 * @param {{
 *   getActive?: () => object | null,
 *   getCompleted?: () => object[],
 * }} [hooks]
 */
export function bindMissionsScreen(root, hooks = {}) {
  const listEl = root.querySelector('[data-mission-list]');
  const detail = root.querySelector('[data-mission-detail]');
  const noteEl = root.querySelector('[data-mission-note]');
  /** @type {string | null} */
  let selectedId = null;

  function collect() {
    /** @type {object[]} */
    const rows = [];
    const active = typeof hooks.getActive === 'function' ? hooks.getActive() : null;
    if (active) {
      rows.push({
        id: active.id || 'active',
        title: active.title || 'Active mission',
        description: active.description || '',
        status: 'active',
        objectives: Array.isArray(active.objectives) ? active.objectives : [],
        location: active.location || '',
        placeholder: !!active.placeholder,
      });
    }
    const completed = typeof hooks.getCompleted === 'function' ? hooks.getCompleted() : [];
    for (const entry of completed || []) {
      rows.push({
        id: entry.id || `done-${rows.length}`,
        title: entry.title || 'Completed',
        description: entry.description || '',
        status: 'completed',
        objectives: Array.isArray(entry.objectives) ? entry.objectives : [],
        location: entry.location || '',
        placeholder: !!entry.placeholder,
      });
    }
    for (const entry of PLACEHOLDER_AVAILABLE_MISSIONS) {
      if (rows.some((row) => row.id === entry.id)) continue;
      rows.push({ ...entry });
    }
    return rows;
  }

  function paintDetail(rows) {
    if (!detail) return;
    const mission = rows.find((row) => row.id === selectedId) || rows[0] || null;
    selectedId = mission?.id ?? null;
    if (!mission) {
      detail.innerHTML = '<p class="game-ui-muted">No missions are available.</p>';
      return;
    }
    const objectives = (mission.objectives || [])
      .map((line) => `<li>${escapeHtml(line)}</li>`)
      .join('');
    detail.innerHTML = `
      <p class="game-ui-status is-${escapeHtml(mission.status)}">${escapeHtml(mission.status)}</p>
      <h3>${escapeHtml(mission.title)}</h3>
      ${mission.location ? `<p class="game-ui-meta">${escapeHtml(mission.location)}</p>` : ''}
      <p>${escapeHtml(mission.description || 'No briefing.')}</p>
      ${objectives ? `<h4>Objectives</h4><ul class="game-ui-objectives">${objectives}</ul>` : ''}
      ${mission.placeholder ? '<p class="game-ui-banner">Placeholder mission — not linked to progression.</p>' : ''}
    `;
  }

  /** Key of the data and selection that the last paint showed. */
  let paintedKey = null;

  /**
   * Rebuild the screen. The game calls this on every frame while the Field Kit is open,
   * so it returns at once when nothing that the screen shows has changed.
   * @param {boolean} [force]  Rebuild even when nothing has changed.
   */
  function paint(force = false) {
    const rows = collect();
    if (force !== true && JSON.stringify([selectedId, rows]) === paintedKey) return;
    if (listEl) {
      listEl.replaceChildren();
      if (rows.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'game-ui-muted';
        empty.textContent = 'No active jobs.';
        listEl.append(empty);
      }
      for (const mission of rows) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'game-ui-mission';
        if (mission.id === selectedId) button.classList.add('is-active');
        button.innerHTML = `
          <span class="game-ui-status is-${escapeHtml(mission.status)}">${escapeHtml(mission.status)}</span>
          <span class="game-ui-mission-title">${escapeHtml(mission.title)}</span>
        `;
        button.addEventListener('click', () => {
          selectedId = mission.id;
          paint();
        });
        listEl.append(button);
      }
    }
    paintDetail(rows);
    if (noteEl) {
      noteEl.hidden = !rows.some((row) => row.placeholder);
    }
    // Take the key after painting, because the detail pane can pick a default selection.
    paintedKey = JSON.stringify([selectedId, rows]);
  }

  return {
    show() {
      selectedId = null;
      paint(true);
    },
    refresh() {
      paint();
    },
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
