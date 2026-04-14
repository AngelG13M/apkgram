/**
 * Context de Actividades y Notificaciones
 * Manejo del estado de notificaciones
 */

import React, { createContext, useContext, useState, ReactNode } from 'react';
import { Notification, ActivityState } from '../types';
import {
  getUserNotifications,
  getUnreadNotificationCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification as deleteNotificationRecord,
} from '../database/notificationRepository';
import { useAuth } from './AuthContext';

interface ActivityContextType extends ActivityState {
  loadNotifications: () => Promise<void>;
  markAsRead: (notificationId: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  deleteNotification: (notificationId: string) => Promise<void>;
  addNotification: (notification: Notification) => void;
}

const ActivityContext = createContext<ActivityContextType | undefined>(undefined);

export const ActivityProvider = ({ children }: { children: ReactNode }) => {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  
  const { user } = useAuth();

  const loadNotifications = async () => {
    if (!user) {
      setError('Usuario no autenticado');
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const notifs = await getUserNotifications(user.id, 50);
      const count = await getUnreadNotificationCount(user.id);
      setNotifications(notifs);
      setUnreadCount(count);
      setIsLoading(false);
    } catch (err) {
      setIsLoading(false);
      setError(err instanceof Error ? err.message : 'Error cargando notificaciones');
    }
  };

  const markAsRead = async (notificationId: string) => {
    try {
      await markNotificationAsRead(notificationId);
      const newNotifications = notifications.map((n) =>
        n.id === notificationId ? { ...n, isRead: true } : n
      );
      setNotifications(newNotifications);
      setUnreadCount(Math.max(0, unreadCount - 1));
    } catch (err) {
      console.error('Error marking notification as read:', err);
    }
  };

  const markAllAsRead = async () => {
    if (!user) return;

    try {
      await markAllNotificationsAsRead(user.id);
      const newNotifications = notifications.map((n) => ({ ...n, isRead: true }));
      setNotifications(newNotifications);
      setUnreadCount(0);
    } catch (err) {
      console.error('Error marking all as read:', err);
    }
  };

  const deleteNotification = async (notificationId: string) => {
    try {
      await deleteNotificationRecord(notificationId);
      const n = notifications.find((notif) => notif.id === notificationId);
      if (n && !n.isRead) {
        setUnreadCount(Math.max(0, unreadCount - 1));
      }
      const newNotifications = notifications.filter((n) => n.id !== notificationId);
      setNotifications(newNotifications);
    } catch (err) {
      console.error('Error deleting notification:', err);
    }
  };

  const addNotification = (notification: Notification) => {
    setNotifications([notification, ...notifications]);
    if (!notification.isRead) {
      setUnreadCount(unreadCount + 1);
    }
  };

  const value = {
    notifications,
    isLoading,
    error,
    unreadCount,
    loadNotifications,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    addNotification,
  };

  return <ActivityContext.Provider value={value}>{children}</ActivityContext.Provider>;
};

export const useActivity = () => {
  const context = useContext(ActivityContext);
  if (context === undefined) {
    throw new Error('useActivity debe ser usado dentro de un ActivityProvider');
  }
  return context;
};
