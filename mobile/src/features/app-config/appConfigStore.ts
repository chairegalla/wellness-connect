import { appConfigSchema, type AppConfig, type Feature } from '@wellness/contracts';
import { z } from 'zod';
import { create } from 'zustand';
import { publicRequest } from '@/lib/api';
import { APP_VERSION } from '@/lib/config';
import { readSecure, writeSecure } from '@/lib/secureStorage';

const CONFIG_KEY = 'app-config';
const DISMISSED_KEY = 'dismissed-update';
const dismissedSchema = z.object({ version: z.string() });
/** The longest wait that a timer can handle, about 24 days. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** What keeps the whole app closed for now. */
export type Gate = 'update' | 'maintenance';

type AppConfigState = {
  /** Null until the backend has answered once on this phone. Then nothing is blocked or hidden. */
  config: AppConfig | null;
  gate: Gate | null;
  /** The recommended version that the patient does not want to hear about again. */
  dismissedVersion: string | null;
  /** Uses the last answer that was saved, so that a launch with no network is checked too. */
  restore: () => Promise<void>;
  /** Returns whether the backend answered. */
  refresh: () => Promise<boolean>;
  dismissUpdate: () => void;
};

export const useAppConfigStore = create<AppConfigState>()((set, get) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Follows the clock too: maintenance starts and ends while the app is open. */
  const apply = (config: AppConfig) => {
    clearTimeout(timer);
    const now = Date.now();
    set({ config, gate: gateOf(config, now) });
    const { startsAt, endsAt } = config.maintenance ?? {};
    const next = [startsAt, endsAt]
      .map((time) => (time ? Date.parse(time) : 0))
      .find((time) => time > now);
    if (next) timer = setTimeout(() => apply(config), Math.min(next - now, MAX_TIMER_MS));
  };

  return {
    config: null,
    gate: null,
    dismissedVersion: null,

    restore: async () => {
      const [config, dismissed] = await Promise.all([
        readSecure(CONFIG_KEY, appConfigSchema).catch(() => null),
        readSecure(DISMISSED_KEY, dismissedSchema).catch(() => null),
      ]);
      if (dismissed) set({ dismissedVersion: dismissed.version });
      // The backend may have answered in the meantime.
      if (config && !get().config) apply(config);
    },

    refresh: async () => {
      try {
        const config = await publicRequest('/v1/app-config', appConfigSchema);
        apply(config);
        await writeSecure(CONFIG_KEY, config).catch(() => undefined);
        return true;
      } catch {
        return false;
      }
    },

    dismissUpdate: () => {
      const version = get().config?.recommendedVersion;
      if (!version) return;
      set({ dismissedVersion: version });
      void writeSecure(DISMISSED_KEY, { version }).catch(() => undefined);
    },
  };
});

export function isOlder(version: string, than: string): boolean {
  const [a, b] = [version, than].map((text) => text.split('.').map(Number));
  const index = a!.findIndex((part, i) => part !== b![i]);
  return index >= 0 && a![index]! < b![index]!;
}

function gateOf({ minimumVersion, maintenance }: AppConfig, now: number): Gate | null {
  if (isOlder(APP_VERSION, minimumVersion)) return 'update';
  if (!maintenance || now < Date.parse(maintenance.startsAt)) return null;
  return maintenance.endsAt && now >= Date.parse(maintenance.endsAt) ? null : 'maintenance';
}

/** Whether the hospital offers this part of the app right now. Hide it if not. */
export function useFeature(feature: Feature): boolean {
  return useAppConfigStore(({ config }) => config?.features[feature] ?? true);
}
