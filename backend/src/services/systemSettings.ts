import { prisma } from '../utils/prisma';

/** Admin-controlled switches. Defaults apply until an admin saves a value. */
export interface SystemSettings {
  signupsEnabled: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
}

export const DEFAULT_SETTINGS: SystemSettings = {
  signupsEnabled: true,
  maintenanceMode: false,
  maintenanceMessage: 'DocWise is down for maintenance. Please try again shortly.',
};

const TTL_MS = 15_000;
let cache: { at: number; value: SystemSettings } | null = null;

/** Read settings, cached briefly because maintenance mode is checked on every request. */
export async function getSettings(): Promise<SystemSettings> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const rows = await prisma.systemSetting.findMany();
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const value: SystemSettings = {
    signupsEnabled: typeof stored.signupsEnabled === 'boolean' ? stored.signupsEnabled : DEFAULT_SETTINGS.signupsEnabled,
    maintenanceMode: typeof stored.maintenanceMode === 'boolean' ? stored.maintenanceMode : DEFAULT_SETTINGS.maintenanceMode,
    maintenanceMessage: typeof stored.maintenanceMessage === 'string' && stored.maintenanceMessage.trim() ? stored.maintenanceMessage : DEFAULT_SETTINGS.maintenanceMessage,
  };
  cache = { at: Date.now(), value };
  return value;
}

export async function updateSettings(patch: Partial<SystemSettings>, adminId: string): Promise<SystemSettings> {
  await prisma.$transaction(
    Object.entries(patch)
      .filter(([, v]) => v !== undefined)
      .map(([key, value]) =>
        prisma.systemSetting.upsert({
          where: { key },
          create: { key, value: value as any, updatedBy: adminId },
          update: { value: value as any, updatedBy: adminId },
        }),
      ),
  );
  cache = null;
  return getSettings();
}

/** For tests. */
export function clearSettingsCache() {
  cache = null;
}
