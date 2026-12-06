export class MainMenu {
  constructor(onStart) {
    this.root = document.querySelector('#menu');
    this.button = document.querySelector('#start-button');
    if (!this.root || !this.button) {
      throw new Error('Main menu is missing from the page.');
    }
    this.button.addEventListener('click', () => {
      this.button.blur();
      onStart();
    });
  }

  show() {
    this.root.hidden = false;
    this.button.focus();
  }

  hide() {
    this.root.hidden = true;
  }
}
