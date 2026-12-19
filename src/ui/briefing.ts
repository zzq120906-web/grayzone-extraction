import { UiScript } from '@seastar/liko3d';
import type { GameData } from '../config';

type SelectField = 'weaponId' | 'medId' | 'containerId' | 'difficulty';

const SELECT_FIELDS: readonly SelectField[] = ['weaponId', 'medId', 'containerId', 'difficulty'];

export class BriefingUi extends UiScript<GameData> {
  onMount(): void {
    this.sync();
    this.on('click', '[data-field]', (el) => {
      const field = el.dataset.field as SelectField | undefined;
      const value = el.dataset.value;
      if (!field || !value || !SELECT_FIELDS.includes(field)) return;
      this.setData(field, value as GameData[SelectField]);
      this.broadcast('select', { field, value });
      this.sync();
    });
    this.on('click', '[data-start]', () => {
      this.broadcast('start-raid');
    });
  }

  onDataChange(): void {
    this.sync();
  }

  private sync(): void {
    for (const field of SELECT_FIELDS) {
      const current = this.getData(field);
      const options = this.root.querySelectorAll<HTMLElement>(`[data-field="${field}"]`);
      for (const option of options) {
        option.classList.toggle('active', option.dataset.value === current);
      }
    }
  }
}
