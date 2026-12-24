import { useMemo } from 'react';
import { Slot, useRouter, usePathname, type Href } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider, NavShell, Screen, Spinner, type NavItem } from '@bygsmart/ui';
import { I18nProvider, useTranslation } from '@bygsmart/i18n';
import { AuthProvider, useSession, uploadToStorage } from '@bygsmart/api-client';
import { RepositoryProvider, readSyncBaseUrl, type BackendConfig } from '../src/db/react';
import { authClient } from '../src/auth/client';
import { AuthFlow } from '../src/screens/AuthFlow';
import { MfaChallengeScreen } from '../src/screens/MfaChallengeScreen';
import { moduleNav } from '../src/registry/nav';

interface ShellNav extends NavItem {
  route: Href;
  order: number;
}

type TFn = ReturnType<typeof useTranslation>['t'];

// Module items come from the registry (moduleNav), so gating a module removes its item
// without touching the shell.
//
// Kernel nav (home + more) frames the registry items and is translated; module
// labels stay the manifest's Danish display name (the ModuleManifest contract).
function buildNav(t: TFn): ShellNav[] {
  const kernel: ShellNav[] = [
    { key: 'index', label: t('nav.home'), icon: 'home', route: '/', order: 0 },
    { key: 'more', label: t('nav.more'), icon: 'more', route: '/more', order: 99 },
  ];
  const fromRegistry: ShellNav[] = moduleNav().map((c) => ({
    key: c.to,
    label: c.label,
    icon: c.icon,
    route: c.to as Href,
    order: c.order,
    railOnly: c.surface === 'rail',
  }));
  return [...kernel, ...fromRegistry].sort((a, b) => a.order - b.order);
}

function Shell() {
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useTranslation();
  const nav = useMemo(() => buildNav(t), [t]);
  // Detail pages keep their list highlighted (/quote/x → /quotes, /project/x → /projects),
  // and the settings pages keep Mere, which is where they are.
  const section = pathname
    .replace(/^\/(quote|project)\/.*$/, '/$1s')
    .replace(/^\/(company|change-password|mfa-enroll)$/, '/more');
  const activeKey = nav.find((n) => n.route === section)?.key ?? 'index';
  return (
    <NavShell
      items={nav}
      activeKey={activeKey}
      centerAction={{ icon: 'plus', label: t('nav.create'), onPress: () => router.navigate('/projects' as Href) }}
      onSelect={(key) => {
        const item = nav.find((n) => n.key === key);
        if (item) router.navigate(item.route);
      }}
    >
      <Slot />
    </NavShell>
  );
}

/** The signed-in app: builds the backend wiring from the live session and mounts the
 * repository + shell. Rendered only past the auth gate, so a session is present. */
function AuthedApp() {
  const { session, getToken } = useSession();
  const baseUrl = readSyncBaseUrl();
  const client = authClient; // capture once so it narrows to non-null below
  const backend: BackendConfig | null =
    baseUrl && session && client
      ? {
          baseUrl,
          getToken,
          userId: session.user.id,
          mediaTransport: {
            upload: (bucket, path, bytes, contentType) => uploadToStorage(client, bucket, path, bytes, contentType),
          },
        }
      : null;
  return (
    <RepositoryProvider backend={backend}>
      <Shell />
    </RepositoryProvider>
  );
}

/** Auth gate: while a backend is configured, require sign-in; otherwise (offline-first
 * dev with no Supabase) go straight in. */
function Gate() {
  const { isLoading, session, mfaPending } = useSession();
  const backendConfigured = !!readSyncBaseUrl();
  if (isLoading) {
    return (
      <Screen>
        <Spinner />
      </Screen>
    );
  }
  // A half-authenticated session (password OK, second factor still owed) → challenge.
  if (session && mfaPending) return <MfaChallengeScreen />;
  if (backendConfigured && !session) return <AuthFlow />;
  return <AuthedApp />;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <I18nProvider>
        <ThemeProvider>
          {authClient ? (
            <AuthProvider client={authClient}>
              <Gate />
            </AuthProvider>
          ) : (
            // No Supabase configured → offline-first, no login.
            <RepositoryProvider backend={null}>
              <Shell />
            </RepositoryProvider>
          )}
        </ThemeProvider>
      </I18nProvider>
    </SafeAreaProvider>
  );
}
