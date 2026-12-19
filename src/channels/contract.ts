/**
 * Product differences between distribution channels: UI, copy and flows that exist on one channel only.
 * Capability differences (ranking, sharing, ads…) use `runtime.capabilities.get()` instead.
 * Add optional hooks as the game needs them; every channel module is type-checked against this contract.
 */
export interface ChannelAction {
  /** Stable key, e.g. `tip`. */
  id: string;
  /** Text shown to players. */
  label: string;
  run: () => void | Promise<void>;
}

export interface ChannelModule {
  /** Entries only this channel shows, e.g. a button on the result screen. */
  actions?: ChannelAction[];
}

export function defineChannel(module: ChannelModule): ChannelModule {
  return module;
}
