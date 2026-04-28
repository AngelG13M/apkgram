/**
 * Context de Posts (Feed)
 * Manejo del estado del feed de posts
 */

import React, { createContext, useContext, useState, ReactNode, useCallback, useMemo } from 'react';
import { PostWithUser, PostsState } from '../types';
import {
  deletePost as deletePostRecord,
  getFeedPosts,
  getLocalFeedPosts,
  likePost,
  unlikePost,
  savePost,
  synchronizePendingPosts,
  unsavePost,
} from '../database/postRepository';
import { useAuth } from './AuthContext';

const FEED_REQUEST_TIMEOUT_MS = 4500;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('feed-timeout')), timeoutMs);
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

interface PostsContextType extends PostsState {
  loadPosts: (refresh?: boolean) => Promise<void>;
  loadMorePosts: () => Promise<void>;
  toggleLike: (postId: string) => Promise<void>;
  toggleSave: (postId: string) => Promise<void>;
  deletePost: (postId: string) => Promise<void>;
  updatePost: (postId: string, post: PostWithUser) => void;
}

const PostsContext = createContext<PostsContextType | undefined>(undefined);

export const PostsProvider = ({ children }: { children: ReactNode }) => {
  const [posts, setPosts] = useState<PostWithUser[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(true);
  const [page, setPage] = useState<number>(0);
  
  const { user } = useAuth();

  const loadPosts = useCallback(async (refresh = true) => {
    if (!user) {
      setError('Usuario no autenticado');
      return;
    }

    setIsLoading(true);
    setError(null);
    const newPage = refresh ? 0 : page;

    try {
      // Local-first: pintar datos locales al instante para soporte offline real.
      const localPosts = await getLocalFeedPosts(20, newPage * 20);
      setPosts(refresh ? localPosts : (prevPosts) => [...prevPosts, ...localPosts]);
      setPage(newPage + 1);
      setHasMore(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error cargando posts');
    } finally {
      setIsLoading(false);
    }

    // Sincronización en background: no bloquea UI.
    (async () => {
      try {
        await synchronizePendingPosts();
        const remote = await withTimeout(
          getFeedPosts(user.id, 20, newPage * 20),
          FEED_REQUEST_TIMEOUT_MS
        );
        setPosts(refresh ? remote : (prevPosts) => [...prevPosts, ...remote]);
        setHasMore(remote.length === 20);
      } catch {
        // Si no hay internet, mantenemos contenido local.
      }
    })();
  }, [user, page]);

  const loadMorePosts = useCallback(async () => {
    if (!hasMore || isLoading || !user) return;

    try {
      const newPage = page;
      let newPosts: PostWithUser[] = [];

      try {
        newPosts = await withTimeout(
          getFeedPosts(user.id, 20, newPage * 20),
          FEED_REQUEST_TIMEOUT_MS
        );
      } catch {
        newPosts = await getLocalFeedPosts(20, newPage * 20);
      }

      setPosts((prevPosts) => [...prevPosts, ...newPosts]);
      setPage(newPage + 1);
      setHasMore(newPosts.length === 20);
    } catch (err) {
      console.error('Error cargando más posts:', err);
    }
  }, [hasMore, isLoading, user, page]);

  const toggleLike = useCallback(async (postId: string) => {
    if (!user) return;

    setPosts((prevPosts) => {
      const post = prevPosts.find((p) => p.id === postId);
      if (!post) return prevPosts;

      const newPosts = prevPosts.map((p) => {
        if (p.id !== postId) return p;
        if (post.isLiked) {
          return { ...p, isLiked: false, likesCount: Math.max(0, p.likesCount - 1) };
        } else {
          return { ...p, isLiked: true, likesCount: p.likesCount + 1 };
        }
      });
      
      // Actualizar en la base de datos de forma asíncrona
      (async () => {
        try {
          if (post.isLiked) {
            await unlikePost(postId, user.id);
          } else {
            await likePost(postId, user.id);
          }
        } catch (err) {
          console.error('Error toggling like:', err);
        }
      })();

      return newPosts;
    });
  }, [user]);

  const toggleSave = useCallback(async (postId: string) => {
    if (!user) return;

    setPosts((prevPosts) => {
      const post = prevPosts.find((p) => p.id === postId);
      if (!post) return prevPosts;

      const newPosts = prevPosts.map((p) =>
        p.id === postId ? { ...p, isSaved: !p.isSaved } : p
      );
      
      // Actualizar en la base de datos de forma asíncrona
      (async () => {
        try {
          if (post.isSaved) {
            await unsavePost(postId, user.id);
          } else {
            await savePost(postId, user.id);
          }
        } catch (err) {
          console.error('Error toggling save:', err);
        }
      })();

      return newPosts;
    });
  }, [user]);

  const deletePost = useCallback(async (postId: string) => {
    await deletePostRecord(postId);
    setPosts((prevPosts) => prevPosts.filter((p) => p.id !== postId));
  }, []);

  const updatePost = useCallback((postId: string, updatedPost: PostWithUser) => {
    setPosts((prevPosts) => prevPosts.map((p) => (p.id === postId ? updatedPost : p)));
  }, []);

  const value = useMemo(() => ({
    posts,
    isLoading,
    error,
    hasMore,
    page,
    loadPosts,
    loadMorePosts,
    toggleLike,
    toggleSave,
    deletePost,
    updatePost,
  }), [posts, isLoading, error, hasMore, page, loadPosts, loadMorePosts, toggleLike, toggleSave, deletePost, updatePost]);

  return <PostsContext.Provider value={value}>{children}</PostsContext.Provider>;
};

export const usePosts = () => {
  const context = useContext(PostsContext);
  if (context === undefined) {
    throw new Error('usePosts debe ser usado dentro de un PostsProvider');
  }
  return context;
};
