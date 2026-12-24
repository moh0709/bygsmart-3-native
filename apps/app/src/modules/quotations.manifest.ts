import type { ModuleManifest } from '@bygsmart/core';

/**
 * Tilbud module. A rail item: the phone bar is full with the daily screens, so on a phone
 * it is reached from "Mere".
 */
export const quotationsManifest: ModuleManifest = {
  id: 'quotations',
  name: 'Tilbud',
  description: 'Lav og følg tilbud til kunder',
  requires: ['projects'],
  entitlement: 'module.quotations',
  nav: [{ to: '/quotes', label: 'Tilbud', icon: 'document', surface: 'rail', order: 40 }],
};
