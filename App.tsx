import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import NetInfo from '@react-native-community/netinfo';
import { RootNavigator } from './src/navigation';
import { initDatabase } from './src/database/sqlite';
import { ensureUserProfile } from './src/database/userRepository';
import { synchronizePendingPosts } from './src/database/postRepository';
import { useAuthStore } from './src/store/authStore';
import { usePostsStore } from './src/store/postsStore';
import { supabase } from './src/lib/supabase';
import { LoadingSpinner } from './src/components/UI';
import './global.css';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

const BOOT_TIMEOUT_MS = 3500;
const SYNC_RETRY_INTERVAL_MS = 12000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('boot-timeout')), timeoutMs);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

export default function App() {
  const [isAppReady, setIsAppReady] = React.useState(false);

  useEffect(() => {
    let syncInFlight = false;

    const triggerPendingSync = async () => {
      if (syncInFlight) return;

      const state = await NetInfo.fetch();
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      if (!online) return;

      syncInFlight = true;
      try {
        const syncedCount = await synchronizePendingPosts();
        if (syncedCount <= 0) return;

        const user = useAuthStore.getState().user;
        if (!user) return;

        await usePostsStore.getState().loadPosts(true);
      } catch {
        // Best-effort: se volvera a intentar automaticamente.
      } finally {
        syncInFlight = false;
      }
    };

    const hydrateAuth = async () => {
      const { data, error } = await supabase.auth.getSession();

      if (error) {
        console.error('❌ Error obteniendo sesión:', error);
        await useAuthStore.getState().loadFromStorage();
        return;
      }

      const session = data.session;
      if (!session?.user) {
        await useAuthStore.getState().loadFromStorage();
        return;
      }

      const user = await ensureUserProfile(session.user, {
        email: session.user.email ?? '',
      });

      useAuthStore.getState().setUser(user);
      useAuthStore.getState().setToken(session.access_token ?? null);
      await useAuthStore.getState().saveToStorage();
    };

    async function init() {
      await initDatabase();
      await withTimeout(synchronizePendingPosts(), BOOT_TIMEOUT_MS).catch(() => {
        // Best-effort en arranque.
      });
      await withTimeout(hydrateAuth(), BOOT_TIMEOUT_MS).catch(() => {
        // Sin internet o demora de auth: continuamos en modo local.
      });

      triggerPendingSync().catch(() => {
        // Si falla aqui, el intervalo periodico lo reintentara.
      });

      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange(async (_event, session) => {
        if (!session?.user) {
          useAuthStore.getState().setUser(null);
          useAuthStore.getState().setToken(null);
          await useAuthStore.getState().saveToStorage();
          return;
        }

        const user = await ensureUserProfile(session.user, {
          email: session.user.email ?? '',
        });

        useAuthStore.getState().setUser(user);
        useAuthStore.getState().setToken(session.access_token ?? null);
        await useAuthStore.getState().saveToStorage();
      });

      const netInfoUnsubscribe = NetInfo.addEventListener((state) => {
        const online = Boolean(state.isConnected && state.isInternetReachable !== false);
        if (!online) return;

        triggerPendingSync().catch(() => {
          // El intervalo periodico mantiene reintentos.
        });
      });

      const syncInterval = setInterval(() => {
        triggerPendingSync().catch(() => {
          // Reintento silencioso en background.
        });
      }, SYNC_RETRY_INTERVAL_MS);

      return () => {
        subscription.unsubscribe();
        netInfoUnsubscribe();
        clearInterval(syncInterval);
      };
    }

    let cleanup: (() => void) | undefined;
    init()
      .then((value) => {
        cleanup = value;
        setIsAppReady(true);
      })
      .catch((err) => {
        console.error('❌ App init error:', err);
        setIsAppReady(true);
      });

    return () => {
      cleanup?.();
    };
  }, []);

  if (!isAppReady) {
    return <LoadingSpinner />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <RootNavigator />
        <StatusBar style="dark" />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
