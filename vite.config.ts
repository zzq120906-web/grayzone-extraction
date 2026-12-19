import { createRequire } from 'node:module';
import { defineConfig } from 'vite';
import { seastarChannels } from '@seastar/seastar-runtime/vite';

const requireModule = createRequire(import.meta.url);
const { gameAssetManifestPlugin } = requireModule(
  '@seastar/game-asset-manifest/vite',
) as typeof import('@seastar/game-asset-manifest/vite');

export default defineConfig(({ mode }) => ({
  base: './',
  // SEASTAR_CHANNEL=<id> builds one channel; platform exports select it automatically.
  plugins: [seastarChannels(), gameAssetManifestPlugin()],
  define: {
    __AIPA_PLAYTEST_SEED__: mode === 'playtest' ? '1' : 'undefined',
  },
}));
