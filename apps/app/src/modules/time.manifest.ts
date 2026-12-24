import type { ModuleManifest } from '@bygsmart/core';

/** Tidsregistrering module — contributes its nav item into the bottom slot. */
export const timeManifest: ModuleManifest = {
  id: 'time',
  name: 'Tid',
  description: 'Registrér og følg brugt tid',
  requires: [],
  entitlement: 'module.time',
  nav: [{ to: '/time', label: 'Tid', icon: 'clock', surface: 'bottom', order: 30 }],
};
