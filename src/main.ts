import { createAssetResolver, createGame } from '@seastar/liko3d';
import { config, loading } from './config';
import { createLevel } from './level';
import { initializeRuntime, disposeRuntime } from '@seastar/seastar-runtime';

function cleanupRuntime(): void {
  window.removeEventListener('pagehide', onPageHide);
  void disposeRuntime().catch(error => console.warn('Platform cleanup failed', error));
}

function onPageHide(event: PageTransitionEvent): void {
  // A cached page will resume with this same Runtime instance.
  if (!event.persisted) {
    cleanupRuntime();
  }
}

window.addEventListener('pagehide', onPageHide);

const playtest = import.meta.env.MODE === 'playtest';
const Game = createGame(config, createLevel, playtest);
const game = new Game();
// init 前订阅，引擎首次测量画布时 HUD 尚未挂载。变量由画布容器传给所有 HUD，1 单位显示为 1 CSS px。
game.app.onResize((width, height) => {
  const app = game.app;
  const scaleX = width / app.designWidth;
  const scale = app.resizeMode === 'fill' ? scaleX : Math.min(scaleX, height / app.designHeight);
  app.canvas.parentElement?.style.setProperty('--liko-hud-px', `${1 / scale}px`);
});
void initializeRuntime().catch(error => console.warn('Platform capabilities unavailable', error));

async function startGame(): Promise<void> {
  const screen = document.getElementById('liko3d-loading');
  // 热更新重新执行入口时，首轮的启动层已移除。
  if (!screen) return game.init();
  const status = screen.querySelector('[role="status"]')!;
  if (loading.title) screen.querySelector('strong')!.textContent = loading.title;
  if (loading.message) status.textContent = loading.message;
  if (loading.showIcon) screen.classList.add('show-icon');
  if (loading.background) screen.style.background = loading.background;
  if (loading.textColor) screen.style.color = loading.textColor;
  if (loading.accent) screen.style.setProperty('--accent', loading.accent);

  // 可见时才请求装饰图，避免延迟页面 load 事件。下载成功前只显示主题背景。
  if (loading.backgroundImage && config.manifest) {
    const assets = createAssetResolver(config.manifest);
    if (assets.has(loading.backgroundImage)) {
      const image = new Image();
      image.alt = '';
      image.loading = 'lazy';
      image.fetchPriority = 'low';
      image.style.opacity = '0';
      image.onload = () => image.style.removeProperty('opacity');
      image.onerror = () => image.remove();
      image.src = assets.resolve(loading.backgroundImage);
      screen.prepend(image);
    }
  }

  // 画布被覆盖时仍会收到 window 键盘事件，避免把加载期间的按键带入第一帧。
  const blockKey = (event: KeyboardEvent) => event.stopImmediatePropagation();
  window.addEventListener('keydown', blockKey, true);
  try {
    // 给启动层一次绘制机会。页面切到后台或预览 iframe 不可见时，RAF 可能暂停。
    if (!playtest && !document.hidden) {
      await new Promise<void>(resolve => {
        const timeout = window.setTimeout(resolve, 150);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          clearTimeout(timeout);
          resolve();
        }));
      });
    }
    if (game.destroyed) return;
    await game.init();
  } catch (error) {
    if (game.destroyed) return;
    console.error('[liko3d] Game initialization failed', error);
    screen.querySelector('.track')!.remove();
    status.textContent = '加载失败，请重试';
    const retry = screen.querySelector('button')!;
    retry.hidden = false;
    retry.onclick = () => location.reload();
    game.destroy();
    return;
  } finally {
    window.removeEventListener('keydown', blockKey, true);
  }

  // init 已提交首帧并通知宿主。试玩截图不能带启动层，普通打开时淡出不再阻挡操作。
  if (game.destroyed) return;
  if (playtest || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    screen.remove();
  } else {
    screen.style.pointerEvents = 'none';
    screen.animate([{ opacity: 1 }, { opacity: 0 }], 150).onfinish = () => screen.remove();
  }
}

void startGame();

import.meta.hot?.dispose(() => {
  cleanupRuntime();
  game.destroy();
});
