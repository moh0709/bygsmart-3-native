// The nav items of the enabled modules, for the shell and for the "Mere" page.
// entitlements → enabled set → requires-closure → slot collection. No entitlements are
// loaded yet, so this fails open (all modules); gating a module removes its item here.
import { collectSlot, computeEnabledModules, resolveActiveManifests, type NavContribution } from '@bygsmart/core';
import { ALL_MANIFESTS } from './manifests';

export function moduleNav(): NavContribution[] {
  return collectSlot(resolveActiveManifests(computeEnabledModules(null), ALL_MANIFESTS), 'nav');
}
