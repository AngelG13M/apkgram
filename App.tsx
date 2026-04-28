import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import NetInfo from '@react-native-community/netinfo';
import { RootNavigator } from './src/navigation';
import { initDatabase } from './src/database/sqlite';
import { ensureUserProfile } from './src/database/userRepository';
import { synchronizePendingPosts } from './src/database/postRepository';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { PostsProvider, usePosts } from './src/context/PostsContext';
import { ActivityProvider } from './src/context/ActivityContext';
import { SearchProvider } from './src/context/SearchContext';
import { StoriesProvider } from './src/context/StoriesContext';
import { supabase } from './src/lib/supabase';
import { LoadingSpinner } from './src/components/UI';
import './global.css';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

const BOOT_TIMEOUT_MS = 1500; // Reducido para carga más rápida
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

function AppContent() {
  const [isAppReady, setIsAppReady] = React.useState(false);
  const { user, setUser, setToken, loadFromStorage, saveToStorage } = useAuth();
  const { loadPosts } = usePosts();

  useEffect(() => {
    let syncInFlight = false;
    let mounted = true;

    const triggerPendingSync = async () => {
      if (syncInFlight) return;

      const state = await NetInfo.fetch();
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      if (!online) return;

      syncInFlight = true;
      try {
        const syncedCount = await synchronizePendingPosts();
        if (syncedCount <= 0) return;

        if (!user) return;

        await loadPosts(true);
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
        await loadFromStorage();
        return;
      }

      const session = data.session;
      if (!session?.user) {
        await loadFromStorage();
        return;
      }

      const userData = await ensureUserProfile(session.user, {
        email: session.user.email ?? '',
      });

      setUser(userData);
      setToken(session.access_token ?? null);
      await saveToStorage();
    };

    async function init() {
      // Inicializar base de datos primero (rápido, solo una vez)
      try {
        await initDatabase();
        console.log('✅ DB lista');
      } catch (error) {
        console.error('❌ Error inicializando DB:', error);
        // Continuar de todos modos para que la app no se bloquee
      }

      // Sync en background - no bloquea la carga inicial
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
          setUser(null);
          setToken(null);
          await saveToStorage();
          return;
        }

        const userData = await ensureUserProfile(session.user, {
          email: session.user.email ?? '',
        });

        setUser(userData);
        setToken(session.access_token ?? null);
        await saveToStorage();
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
        if (mounted) setIsAppReady(true);
      })
      .catch((err) => {
        console.error('❌ App init error:', err);
        if (mounted) setIsAppReady(true);
      });

    return () => {
      mounted = false;
      cleanup?.();
    };
  }, []);

  if (!isAppReady) {
    return <LoadingSpinner />;
  }

  return (
    <>
      <RootNavigator />
      <StatusBar style="dark" />
    </>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AuthProvider>
          <PostsProvider>
            <ActivityProvider>
              <SearchProvider>
                <StoriesProvider>
                  <AppContent />
                </StoriesProvider>
              </SearchProvider>
            </ActivityProvider>
          </PostsProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
