/**
 * Context de Búsqueda
 * Manejo del estado de búsqueda de usuarios y posts
 */

import React, { createContext, useContext, useState, ReactNode, useCallback, useMemo } from 'react';
import { SearchState } from '../types';
import { searchUsers } from '../database/userRepository';

interface SearchContextType extends SearchState {
  searchUsersAndPosts: (query: string) => Promise<void>;
  clearSearch: () => void;
  setQuery: (query: string) => void;
}

const SearchContext = createContext<SearchContextType | undefined>(undefined);

export const SearchProvider = ({ children }: { children: ReactNode }) => {
  const [query, setQueryState] = useState<string>('');
  const [results, setResults] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const searchUsersAndPosts = useCallback(async (searchQuery: string) => {
    if (!searchQuery.trim()) {
      setResults([]);
      setQueryState('');
      return;
    }

    setIsLoading(true);
    setError(null);
    setQueryState(searchQuery);
    try {
      const users = await searchUsers(searchQuery, 20);
      setResults(users);
      setIsLoading(false);
    } catch (err) {
      setIsLoading(false);
      setError(err instanceof Error ? err.message : 'Error en búsqueda');
    }
  }, []);

  const clearSearch = useCallback(() => {
    setQueryState('');
    setResults([]);
    setError(null);
  }, []);

  const setQuery = useCallback((q: string) => {
    setQueryState(q);
  }, []);

  const value = useMemo(() => ({
    query,
    results,
    isLoading,
    error,
    searchUsersAndPosts,
    clearSearch,
    setQuery,
  }), [query, results, isLoading, error, searchUsersAndPosts, clearSearch, setQuery]);

  return <SearchContext.Provider value={value}>{children}</SearchContext.Provider>;
};

export const useSearch = () => {
  const context = useContext(SearchContext);
  if (context === undefined) {
    throw new Error('useSearch debe ser usado dentro de un SearchProvider');
  }
  return context;
};
