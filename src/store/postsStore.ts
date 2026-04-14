/**
 * Store de Posts (Feed)
 * Manejo del estado del feed de posts
 */

import { create } from 'zustand';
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
import { useAuthStore } from './authStore';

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

interface PostsStore extends PostsState {
  loadPosts: (refresh?: boolean) => Promise<void>;
  loadMorePosts: () => Promise<void>;
  toggleLike: (postId: string) => Promise<void>;
  toggleSave: (postId: string) => Promise<void>;
  deletePost: (postId: string) => Promise<void>;
  updatePost: (postId: string, post: PostWithUser) => void;
}

export const usePostsStore = create<PostsStore>((set, get) => ({
  posts: [],
  isLoading: false,
  error: null,
  hasMore: true,
  page: 0,

  loadPosts: async (refresh = true) => {
    const user = useAuthStore.getState().user;
    if (!user) {
      set({ error: 'Usuario no autenticado' });
      return;
    }

    set({ isLoading: true, error: null });
    const newPage = refresh ? 0 : get().page;

    try {
      // Local-first: pintar datos locales al instante para soporte offline real.
      const posts = await getLocalFeedPosts(20, newPage * 20);
      set({
        posts: refresh ? posts : [...get().posts, ...posts],
        page: newPage + 1,
        hasMore: true,
      });
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Error cargando posts',
      });
    } finally {
      set({ isLoading: false });
    }

    // Sincronización en background: no bloquea UI.
    (async () => {
      try {
        await synchronizePendingPosts();
        const remote = await withTimeout(
          getFeedPosts(user.id, 20, newPage * 20),
          FEED_REQUEST_TIMEOUT_MS
        );
        set({
          posts: refresh ? remote : [...get().posts, ...remote],
          hasMore: remote.length === 20,
        });
      } catch {
        // Si no hay internet, mantenemos contenido local.
      }
    })();
  },

  loadMorePosts: async () => {
    if (!get().hasMore || get().isLoading) return;
    const user = useAuthStore.getState().user;
    if (!user) return;

    try {
      const newPage = get().page;
      let posts: PostWithUser[] = [];

      try {
        posts = await withTimeout(getFeedPosts(user.id, 20, newPage * 20), FEED_REQUEST_TIMEOUT_MS);
      } catch {
        posts = await getLocalFeedPosts(20, newPage * 20);
      }

      set({
        posts: [...get().posts, ...posts],
        page: newPage + 1,
        hasMore: posts.length === 20,
      });
    } catch (error) {
      console.error('Error cargando más posts:', error);
    }
  },

  toggleLike: async (postId: string) => {
    const user = useAuthStore.getState().user;
    if (!user) return;

    const post = get().posts.find((p) => p.id === postId);
    if (!post) return;

    try {
      if (post.isLiked) {
        await unlikePost(postId, user.id);
      } else {
        await likePost(postId, user.id);
      }

      const newPosts = get().posts.map((p) => {
        if (p.id !== postId) return p;
        if (post.isLiked) {
          return { ...p, isLiked: false, likesCount: Math.max(0, p.likesCount - 1) };
        } else {
          return { ...p, isLiked: true, likesCount: p.likesCount + 1 };
        }
      });
      set({ posts: newPosts });
    } catch (error) {
      console.error('Error toggling like:', error);
    }
  },

  toggleSave: async (postId: string) => {
    const user = useAuthStore.getState().user;
    if (!user) return;

    const post = get().posts.find((p) => p.id === postId);
    if (!post) return;

    try {
      if (post.isSaved) {
        await unsavePost(postId, user.id);
      } else {
        await savePost(postId, user.id);
      }

      const newPosts = get().posts.map((p) =>
        p.id === postId ? { ...p, isSaved: !p.isSaved } : p
      );
      set({ posts: newPosts });
    } catch (error) {
      console.error('Error toggling save:', error);
    }
  },

  deletePost: async (postId: string) => {
    await deletePostRecord(postId);
    const newPosts = get().posts.filter((p) => p.id !== postId);
    set({ posts: newPosts });
  },

  updatePost: (postId: string, updatedPost: PostWithUser) => {
    const newPosts = get().posts.map((p) => (p.id === postId ? updatedPost : p));
    set({ posts: newPosts });
  },
}));
