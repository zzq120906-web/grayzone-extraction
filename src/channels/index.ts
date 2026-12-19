/**
 * The only channel module shared code imports. Exports replace this file with `./<channel>/index.ts`
 * (or `./default` when that channel has no directory); SeaStar previews include every channel and pick one
 * from `?seastarChannel=<id>`. Keep it unchanged: it is the fallback without the build plugin.
 */
import channel from './default';

/** Selected channel, e.g. `xiaohongshu`; `default` in SeaStar and local builds without a channel. */
export const channelId: string = 'default';

export default channel;
