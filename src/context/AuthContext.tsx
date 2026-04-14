/**
 * Context de Autenticación y Usuario
 * Manejo del estado de autenticación y usuario actual
 */

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User, AuthState } from '../types';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';

interface AuthContextType extends AuthState {
  setUser: (user: User | null) => void;
  setToken: (token: string | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  logout: () => void;
  loadFromStorage: () => Promise<void>;
  saveToStorage: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const logout = () => {
    setUser(null);
    setToken(null);
    setError(null);
    supabase.auth.signOut().catch((error) => {
      console.error('Error cerrando sesión en Supabase:', error);
    });
    AsyncStorage.removeItem('@idatgram_token');
    AsyncStorage.removeItem('@idatgram_user');
  };

  const loadFromStorage = async () => {
    try {
      const storedToken = await AsyncStorage.getItem('@idatgram_token');
      const userJson = await AsyncStorage.getItem('@idatgram_user');

      if (storedToken && userJson) {
        const storedUser = JSON.parse(userJson);
        setToken(storedToken);
        setUser(storedUser);
      }
    } catch (error) {
      console.error('Error cargando auth desde storage:', error);
    }
  };

  const saveToStorage = async () => {
    try {
      if (token) {
        await AsyncStorage.setItem('@idatgram_token', token);
      } else {
        await AsyncStorage.removeItem('@idatgram_token');
      }

      if (user) {
        await AsyncStorage.setItem('@idatgram_user', JSON.stringify(user));
      } else {
        await AsyncStorage.removeItem('@idatgram_user');
      }
    } catch (error) {
      console.error('Error guardando auth en storage:', error);
    }
  };

  const setLoading = (loading: boolean) => {
    setIsLoading(loading);
  };

  const value = {
    user,
    token,
    isLoading,
    error,
    setUser,
    setToken,
    setLoading,
    setError,
    logout,
    loadFromStorage,
    saveToStorage,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth debe ser usado dentro de un AuthProvider');
  }
  return context;
};
