/** 连续按键：同一按钮的最后一根手指抬起或取消时，才结束该动作。 */
export function bindHoldButtons(
  root: HTMLElement,
  selector: string,
  change: (button: HTMLElement, pressed: boolean) => void,
) {
  const owners = new Map<number, HTMLElement>();

  function down(event: PointerEvent): void {
    if (event.button !== 0 || owners.has(event.pointerId) || !(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLElement>(selector);
    if (!button || !root.contains(button) || button.matches(':disabled')) return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    const alreadyHeld = Array.from(owners.values()).includes(button);
    owners.set(event.pointerId, button);
    if (!alreadyHeld) change(button, true);
  }

  function release(id: number): void {
    const button = owners.get(id);
    if (!button) return;
    owners.delete(id);
    if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
    if (!Array.from(owners.values()).includes(button)) change(button, false);
  }
  function up(event: PointerEvent): void {
    if (event.type === 'lostpointercapture' && event.target !== owners.get(event.pointerId)) return;
    release(event.pointerId);
  }
  function clear(): void {
    for (const id of owners.keys()) release(id);
  }

  root.addEventListener('pointerdown', down);
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', up);
  root.addEventListener('lostpointercapture', up);
  window.addEventListener('blur', clear);
  return {
    clear,
    dispose(): void {
      root.removeEventListener('pointerdown', down);
      root.removeEventListener('pointerup', up);
      root.removeEventListener('pointercancel', up);
      root.removeEventListener('lostpointercapture', up);
      window.removeEventListener('blur', clear);
      clear();
    },
  };
}
