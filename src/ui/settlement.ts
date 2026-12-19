import { UiScript } from '@seastar/liko3d';
import type { GameData } from '../config';

export class SettlementUi extends UiScript<GameData> {
  onMount(): void {
    this.on('click', '[data-restart]', () => {
      this.broadcast('restart');
    });
    this.sync();
  }

  onDataChange(): void {
    this.sync();
  }

  private sync(): void {
    const phase = this.getData('phase');
    const success = phase === 'extracted';
    const kills = this.getData('kills');
    const lootValue = this.getData('lootValue');
    const lootList = this.getData('lootList');
    const raidTime = this.getData('raidTime');

    const panel = this.$('[data-panel]');
    panel.classList.toggle('success', success);
    panel.classList.toggle('fail', !success);
    this.setText('[data-title]', success ? '撤离成功' : '行动失败');
    this.setText('[data-subtitle]', success ? '携带物资已安全带出' : '你已在交战中倒地，物资部分遗失');
    this.setText('[data-kills]', `${kills}`);
    this.setText('[data-value]', `${lootValue}`);
    const minutes = Math.floor(raidTime / 60);
    const seconds = Math.floor(raidTime % 60);
    this.setText('[data-time]', `${minutes}:${seconds.toString().padStart(2, '0')}`);

    const list = this.$('[data-list]');
    list.innerHTML = '';
    if (lootList.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'bag-empty';
      empty.textContent = '本局未带出物资';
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
