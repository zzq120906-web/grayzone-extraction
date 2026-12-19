import { UiScript } from '@seastar/liko3d';
import type { GameData } from '../config';
import { bindHoldButtons } from './hold-buttons';
import { weaponById, medById } from '../data/tables';

export class HudUi extends UiScript<GameData> {
  private hold: { clear(): void; dispose(): void } | null = null;

  onMount(): void {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    if (coarse) {
      this.$('[data-touch]').classList.add('visible');
    }
    this.hold = bindHoldButtons(this.root, '[data-hold]', (button, pressed) => {
      this.broadcast('hold', { action: button.dataset.hold, pressed });
    });
    this.on('click', '[data-action]', (el) => {
      this.broadcast('action', { action: el.dataset.action });
    });
    this.sync();
  }

  onDataChange(): void {
    this.sync();
  }

  onDestroy(): void {
    this.hold?.dispose();
    this.hold = null;
  }

  setPrompt(text: string): void {
    const prompt = this.$('[data-prompt]');
    if (!prompt) return;
    if (text) {
      prompt.textContent = text;
      prompt.hidden = false;
    } else {
      prompt.hidden = true;
    }
  }

  private sync(): void {
    const hp = this.getData('hp');
    const armor = this.getData('armor');
    const ammo = this.getData('ammo');
    const reserve = this.getData('reserve');
    const kills = this.getData('kills');
    const lootCount = this.getData('lootCount');
    const lootValue = this.getData('lootValue');
    const medId = this.getData('medId');
    const medCount = this.getData('medCount');
    const weaponId = this.getData('weaponId');
    const extract = this.getData('extractProgress');
    const bagOpen = this.getData('bagOpen');
    const lootList = this.getData('lootList');

    this.setStyle('[data-hp]', { width: `${Math.max(0, Math.min(100, hp))}%` });
    this.setStyle('[data-armor]', { width: `${Math.max(0, Math.min(100, armor))}%` });
    this.setText('[data-ammo]', `${ammo}`);
    this.setText('[data-reserve]', `${reserve}`);
    this.setText('[data-kills]', `${kills}`);
    this.setText('[data-loot-count]', `${lootCount}`);
    this.setText('[data-loot-value]', `${(lootValue / 1000).toFixed(1)}`);
    this.setText('[data-weapon-name]', weaponById(weaponId).name);
    this.setText('[data-med]', `${medById(medId).name} ×${medCount}`);

    const extractWrap = this.$('[data-extract-wrap]');
    extractWrap.hidden = extract <= 0;
    this.setStyle('[data-extract]', { width: `${Math.max(0, Math.min(100, extract * 100))}%` });

    this.$('[data-bag]').classList.toggle('open', bagOpen);
    const list = this.$('[data-loot-list]');
    list.innerHTML = '';
    if (lootList.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'bag-empty';
      empty.textContent = '背包为空';
      list.appendChild(empty);
    } else {
      for (const item of lootList) {
        const row = document.createElement('div');
        row.className = 'bag-item';
        const name = document.createElement('span');
        name.textContent = item.name;
        const value = document.createElement('span');
        value.textContent = `${item.value}`;
        row.appendChild(name);
        row.appendChild(value);
        list.appendChild(row);
      }
    }
  }
}
