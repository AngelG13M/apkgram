/**
 * Context de Historias
 * Manejo del estado de historias
 */

import React, { createContext, useContext, useState, ReactNode, useCallback, useMemo } from 'react';
import { StoriesState } from '../types';
import {
  getActiveStoriesForFeed,
  recordStoryView,
  cleanExpiredStories,
} from '../database/storyRepository';
import { useAuth } from './AuthContext';

interface StoriesContextType extends StoriesState {
  loadStories: () => Promise<void>;
  recordView: (storyId: string) => Promise<void>;
  dismissStory: (userId: string) => void;
  cleanExpired: () => Promise<void>;
}

const StoriesContext = createContext<StoriesContextType | undefined>(undefined);

export const StoriesProvider = ({ children }: { children: ReactNode }) => {
  const [stories, setStories] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  
  const { user } = useAuth();

  const loadStories = useCallback(async () => {
    if (!user) {
      setError('Usuario no autenticado');
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const storiesData = await getActiveStoriesForFeed(user.id);
      setStories(storiesData);
      setIsLoading(false);
    } catch (err) {
      setIsLoading(false);
      setError(err instanceof Error ? err.message : 'Error cargando historias');
    }
  }, [user]);

  const recordView = useCallback(async (storyId: string) => {
    if (!user) return;

    try {
      await recordStoryView(storyId, user.id);
    } catch (err) {
      console.error('Error recording story view:', err);
    }
  }, [user]);

  const dismissStory = useCallback((userId: string) => {
    setStories((prevStories) => prevStories.filter((s) => s.user.id !== userId));
  }, []);

  const cleanExpired = useCallback(async () => {
    try {
      await cleanExpiredStories();
      await loadStories();
    } catch (err) {
      console.error('Error cleaning expired stories:', err);
    }
  }, [loadStories]);

  const value = useMemo(() => ({
    stories,
    isLoading,
    error,
    loadStories,
    recordView,
    dismissStory,
    cleanExpired,
  }), [stories, isLoading, error, loadStories, recordView, dismissStory, cleanExpired]);

  return <StoriesContext.Provider value={value}>{children}</StoriesContext.Provider>;
};

export const useStories = () => {
  const context = useContext(StoriesContext);
  if (context === undefined) {
    throw new Error('useStories debe ser usado dentro de un StoriesProvider');
  }
  return context;
};
