export class Garage {
  constructor(game) {
    this.game = game;
    this.open = false;
    this.root = document.createElement('div');
    this.root.id = 'garage';
    this.root.className = 'overlay';
    this.root.hidden = true;
    this.root.innerHTML = `
      <div class="card">
        <h1>Garage</h1>
        <p id="garage-status"></p>
        <div class="row">
          <button type="button" data-action="save">Save</button>
          <button type="button" data-action="close">Close</button>
        </div>
      </div>
    `;
    this.status = this.root.querySelector('#garage-status');
    this.root.addEventListener('click', (event) => {
      const action = event.target instanceof Element ? event.target.dataset.action : '';
      if (action === 'save') {
        const saved = this.game.saveProgress();
        this.status.textContent = saved ? 'Progress saved.' : 'Could not save.';
      }
      if (action === 'close') this.hide();
    });
    document.body.appendChild(this.root);
  }

  show() {
    this.open = true;
    this.root.hidden = false;
    const count = this.game.inventory.items.length;
    this.status.textContent = count === 1 ? '1 item in the hold.' : `${count} items in the hold.`;
  }

  hide() {
    this.open = false;
    this.root.hidden = true;
  }

  toggle() {
    if (this.open) this.hide();
    else this.show();
  }
}
