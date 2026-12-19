export interface FloatingStick {
  readonly active: boolean;
  readonly x: number;
  readonly y: number;
  setEnabled(enabled: boolean): void;
  clear(): void;
  dispose(): void;
}

/** 画布上的隐形摇杆，只输出输入：x 向右、y 向上，长度 0～1。进入可走位阶段时启用。 */
export function createFloatingStick(
  canvas: HTMLCanvasElement,
  {
    radiusPx = 48,
    startsIn = u => u < 0.5,
  }: {
    radiusPx?: number;
    /** 起点相对画布左上角的比例坐标，非 CSS 像素。 */
    startsIn?: (u: number, v: number) => boolean;
  } = {}
): FloatingStick {
  if (!(Number.isFinite(radiusPx) && radiusPx > 0)) throw new Error('radiusPx must be positive');
  const doc = canvas.ownerDocument;
  let owner: number | null = null;
  let clickOwner: number | null = null;
  let originX = 0;
  let originY = 0;
  let x = 0;
  let y = 0;
  let enabled = false;
  let previousTouchAction = '';
  const listeners = new AbortController();
  const opts = { capture: true, signal: listeners.signal };

  function clear(): void {
    const id = owner;
    owner = null;
    x = y = 0;
    if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }

  canvas.addEventListener(
    'pointerdown',
    event => {
      if (event.pointerId === clickOwner) clickOwner = null;
      if (!enabled || owner !== null) return;
      // 触屏指针直接激活；未进入指针锁定的鼠标在左半屏拖拽作为摇杆回退。
      const isTouch = event.pointerType === 'touch';
      const isMouseDrag = event.pointerType === 'mouse' && document.pointerLockElement !== canvas;
      if (!isTouch && !isMouseDrag) return;
      const rect = canvas.getBoundingClientRect();
      if (
        !rect.width ||
        !rect.height ||
        !startsIn((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height)
      )
        return;
      event.stopImmediatePropagation();
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      owner = event.pointerId;
      clickOwner = owner;
      originX = event.clientX;
      originY = event.clientY;
    },
    opts
  );

  canvas.addEventListener(
    'pointermove',
    event => {
      if (event.pointerId !== owner) return;
      event.stopImmediatePropagation();
      const dx = event.clientX - originX;
      const dy = originY - event.clientY;
      const distance = Math.hypot(dx, dy);
      // 忽略轻触抖动；超出死区后保留真实推幅，只在满推时截断。
      const divisor = Math.max(distance, radiusPx);
      x = distance <= radiusPx * 0.06 ? 0 : dx / divisor;
      y = distance <= radiusPx * 0.06 ? 0 : dy / divisor;
    },
    opts
  );

  function end(event: PointerEvent): void {
    if (event.pointerId !== owner) return;
    event.stopImmediatePropagation();
    clear();
  }
  canvas.addEventListener('pointerup', end, opts);
  canvas.addEventListener('pointercancel', end, opts);
  canvas.addEventListener('lostpointercapture', end, opts);
  // 浏览器仍可能在抬指后派发 click，走位手势不能再触发一次场景点击。
  canvas.addEventListener(
    'click',
    event => {
      if (!(event instanceof PointerEvent) || event.pointerType !== 'touch' || event.pointerId !== clickOwner) return;
      clickOwner = null;
      event.stopImmediatePropagation();
      event.preventDefault();
    },
    opts
  );
  doc.defaultView?.addEventListener('blur', clear, opts);
  doc.defaultView?.addEventListener('resize', clear, opts);
  doc.addEventListener(
    'visibilitychange',
    () => {
      if (doc.hidden) clear();
    },
    opts
  );

  function setEnabled(value: boolean): void {
    if (listeners.signal.aborted || enabled === value) return;
    enabled = value;
    if (enabled) {
      previousTouchAction = canvas.style.touchAction;
      canvas.style.touchAction = 'none'; // 首次触摸前告知浏览器，此画布上的拖动由游戏处理。
    } else {
      clear();
      if (canvas.style.touchAction === 'none') canvas.style.touchAction = previousTouchAction;
    }
  }
  return {
    get active() {
      return owner !== null;
    },
    get x() {
      return x;
    },
    get y() {
      return y;
    },
    setEnabled,
    clear,
    dispose() {
      setEnabled(false);
      listeners.abort();
    },
  };
}
