/**
 * Repositorio de Posts usando Supabase
 */

import { Post, PostWithUser, User } from '../types';
import { supabase, resolvedSupabaseAnonKey, resolvedSupabaseUrl } from '../lib/supabase';
import { getUserById, updateUserPostsCount } from './userRepository';
import { executeSql, queryDatabase, queryDatabaseOne, isDatabaseReady } from './sqlite';
import * as FileSystem from 'expo-file-system/legacy';
import NetInfo from '@react-native-community/netinfo';

type PostRow = {
  id: string;
  user_id: string;
  caption: string | null;
  image_url: string;
  likes_count: number | null;
  comments_count: number | null;
  location: string | null;
  created_at: string;
  updated_at: string;
};

type PostLikeRow = {
  post_id: string;
  user_id: string;
  created_at: string;
};

type LocalPostRow = {
  id: string;
  userId: string;
  caption: string;
  imageUrl: string;
  likesCount: number;
  commentsCount: number;
  location: string;
  createdAt: number;
  updatedAt: number;
};

type LocalUserRow = {
  id: string;
  username: string;
  email: string;
  displayName: string;
  bio: string;
  profileImageUrl: string;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  isVerified: number;
  isPrivate: number;
  website: string;
  createdAt: number;
  updatedAt: number;
};

type ProfileRow = {
  id: string;
  username: string;
  email: string;
  display_name: string | null;
  bio: string | null;
  profile_image_url: string | null;
  followers_count: number | null;
  following_count: number | null;
  posts_count: number | null;
  is_verified: boolean | null;
  is_private: boolean | null;
  website: string | null;
  created_at: string;
  updated_at: string;
};

type PendingPostSyncRow = {
  postId: string;
  retryCount: number;
  lastError: string;
  enqueuedAt: number;
  updatedAt: number;
};

type PendingPostActionType = 'like' | 'unlike' | 'save' | 'unsave';

type PendingPostActionSyncRow = {
  actionKey: string;
  actionType: PendingPostActionType;
  postId: string;
  userId: string;
  retryCount: number;
  lastError: string;
  enqueuedAt: number;
  updatedAt: number;
};

export type CreatePostSyncResult = {
  syncStatus: 'synced' | 'queued';
  reason?: string;
};

const toMillis = (value?: string | null): number => {
  if (!value) return Date.now();
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Date.now() : parsed;
};

const CREATE_POST_SYNC_TIMEOUT_MS = 3500;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('create-post-timeout')), timeoutMs);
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

const toPost = (row: PostRow): Post => ({
  id: row.id,
  userId: row.user_id,
  caption: row.caption ?? '',
  imageUrl: row.image_url,
  likesCount: row.likes_count ?? 0,
  commentsCount: row.comments_count ?? 0,
  location: row.location ?? '',
  createdAt: toMillis(row.created_at),
  updatedAt: toMillis(row.updated_at),
});

const toLocalPost = (row: LocalPostRow): Post => ({
  id: row.id,
  userId: row.userId,
  caption: row.caption ?? '',
  imageUrl: row.imageUrl,
  likesCount: row.likesCount ?? 0,
  commentsCount: row.commentsCount ?? 0,
  location: row.location ?? '',
  createdAt: Number(row.createdAt),
  updatedAt: Number(row.updatedAt),
});

const toUserFromProfile = (row: ProfileRow): User => ({
  id: row.id,
  username: row.username,
  email: row.email,
  displayName: row.display_name ?? row.username,
  bio: row.bio ?? '',
  profileImageUrl: row.profile_image_url ?? '',
  followersCount: row.followers_count ?? 0,
  followingCount: row.following_count ?? 0,
  postsCount: row.posts_count ?? 0,
  isVerified: row.is_verified ?? false,
  isPrivate: row.is_private ?? false,
  website: row.website ?? '',
  createdAt: toMillis(row.created_at),
  updatedAt: toMillis(row.updated_at),
});

const toUserFromLocal = (row: LocalUserRow): User => ({
  id: row.id,
  username: row.username,
  email: row.email,
  displayName: row.displayName,
  bio: row.bio,
  profileImageUrl: row.profileImageUrl,
  followersCount: Number(row.followersCount ?? 0),
  followingCount: Number(row.followingCount ?? 0),
  postsCount: Number(row.postsCount ?? 0),
  isVerified: Boolean(row.isVerified),
  isPrivate: Boolean(row.isPrivate),
  website: row.website ?? '',
  createdAt: Number(row.createdAt),
  updatedAt: Number(row.updatedAt),
});

const buildFallbackUser = (userId: string): User => ({
  id: userId,
  username: `user_${userId.slice(0, 6)}`,
  email: `${userId.slice(0, 6)}@local.dev`,
  displayName: 'Usuario local',
  bio: '',
  profileImageUrl: '',
  followersCount: 0,
  followingCount: 0,
  postsCount: 0,
  isVerified: false,
  isPrivate: false,
  website: '',
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

const getContentTypeFromUri = (uri: string): string => {
  const extension = uri.split('?')[0].split('.').pop()?.toLowerCase();
  if (!extension) return 'image/jpeg';
  if (extension === 'jpg') return 'image/jpeg';
  if (extension === 'jpeg') return 'image/jpeg';
  if (extension === 'png') return 'image/png';
  if (extension === 'webp') return 'image/webp';
  return 'application/octet-stream';
};

const getFileExtension = (uri: string): string => {
  const ext = uri.split('?')[0].split('.').pop()?.toLowerCase();
  if (!ext) return 'jpg';
  if (ext === 'jpg' || ext === 'jpeg' || ext === 'png' || ext === 'webp') return ext;
  return 'jpg';
};

async function persistPostImageIfNeeded(
  userId: string,
  postId: string,
  imageUrl: string
): Promise<string> {
  if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
    return imageUrl;
  }

  const rootDir = FileSystem.documentDirectory ?? FileSystem.cacheDirectory;
  if (!rootDir) {
    return imageUrl;
  }

  const baseDir = `${rootDir}post-uploads`;
  const ext = getFileExtension(imageUrl);
  const target = `${baseDir}/${userId}-${postId}-${Date.now()}.${ext}`;

  if (imageUrl.startsWith(`${baseDir}/`)) {
    return imageUrl;
  }

  try {
    const dirInfo = await FileSystem.getInfoAsync(baseDir);
    if (!dirInfo.exists) {
      await FileSystem.makeDirectoryAsync(baseDir, { intermediates: true });
    }

    // Copiamos cualquier URI local (file:// o content://) para que sobreviva al cierre de app.
    await FileSystem.copyAsync({ from: imageUrl, to: target });
    return target;
  } catch (error) {
    console.warn('No se pudo persistir imagen local del post:', error);
  }

  return imageUrl;
}

async function uploadPostImageIfNeeded(userId: string, imageUrl: string): Promise<string> {
  if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
    return imageUrl;
  }

  const ext = imageUrl.split('?')[0].split('.').pop()?.toLowerCase() ?? 'jpg';
  const filePath = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const contentType = getContentTypeFromUri(imageUrl);

  try {
    const response = await fetch(imageUrl);
    const blob = await response.blob();

    const { error: uploadError } = await supabase.storage.from('posts').upload(filePath, blob, {
      contentType,
      upsert: false,
    });

    if (uploadError) {
      throw uploadError;
    }
  } catch (primaryError) {
    const encodedPath = filePath
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    const uploadUrl = `${resolvedSupabaseUrl}/storage/v1/object/posts/${encodedPath}`;

    const {
      data: { session },
    } = await supabase.auth.getSession();

    const bearer = session?.access_token ?? resolvedSupabaseAnonKey;

    const fallback = await FileSystem.uploadAsync(uploadUrl, imageUrl, {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: {
        apikey: resolvedSupabaseAnonKey,
        Authorization: `Bearer ${bearer}`,
        'Content-Type': contentType,
        'x-upsert': 'false',
      },
    });

    if (fallback.status < 200 || fallback.status >= 300) {
      throw new Error(
        `No se pudo subir imagen. storage status=${fallback.status}. primary=${String(primaryError)}`
      );
    }
  }

  const { data } = supabase.storage.from('posts').getPublicUrl(filePath);
  return data.publicUrl;
}

async function getLikeAndSaveMaps(postIds: string[], userId: string) {
  if (postIds.length === 0) {
    return { likedSet: new Set<string>(), savedSet: new Set<string>() };
  }

  const [{ data: likes, error: likesError }, { data: saved, error: savedError }] =
    await Promise.all([
      supabase.from('post_likes').select('post_id').eq('user_id', userId).in('post_id', postIds),
      supabase.from('saved_posts').select('post_id').eq('user_id', userId).in('post_id', postIds),
    ]);

  if (likesError) throw likesError;
  if (savedError) throw savedError;

  return {
    likedSet: new Set((likes ?? []).map((item) => item.post_id as string)),
    savedSet: new Set((saved ?? []).map((item) => item.post_id as string)),
  };
}

async function getLocalLikeAndSaveMaps(postIds: string[], userId: string) {
  if (postIds.length === 0) {
    return { likedSet: new Set<string>(), savedSet: new Set<string>() };
  }

  const placeholders = postIds.map(() => '?').join(', ');

  const likedRows = await queryDatabase<{ postId: string }>(
    `SELECT postId FROM post_likes
     WHERE userId = ? AND postId IN (${placeholders})`,
    [userId, ...postIds]
  );

  const savedRows = await queryDatabase<{ postId: string }>(
    `SELECT postId FROM saved_posts
     WHERE userId = ? AND postId IN (${placeholders})`,
    [userId, ...postIds]
  );

  return {
    likedSet: new Set((likedRows ?? []).map((item) => item.postId)),
    savedSet: new Set((savedRows ?? []).map((item) => item.postId)),
  };
}

async function hasLocalPostLike(postId: string, userId: string): Promise<boolean> {
  const row = await queryDatabaseOne<{ postId: string }>(
    'SELECT postId FROM post_likes WHERE postId = ? AND userId = ? LIMIT 1',
    [postId, userId]
  );
  return Boolean(row?.postId);
}

async function hasLocalSavedPost(postId: string, userId: string): Promise<boolean> {
  const row = await queryDatabaseOne<{ postId: string }>(
    'SELECT postId FROM saved_posts WHERE postId = ? AND userId = ? LIMIT 1',
    [postId, userId]
  );
  return Boolean(row?.postId);
}

async function updateLocalPostLikesCount(postId: string, delta: number): Promise<void> {
  await executeSql(
    `UPDATE posts
     SET likesCount = MAX(0, likesCount + ?),
         updatedAt = ?
     WHERE id = ?`,
    [delta, Date.now(), postId]
  );
}

async function syncRemotePostLikesCount(postId: string): Promise<void> {
  const { count, error } = await supabase
    .from('post_likes')
    .select('*', { count: 'exact', head: true })
    .eq('post_id', postId);

  if (error) throw error;

  const totalLikes = count ?? 0;
  const { error: updateError } = await supabase
    .from('posts')
    .update({ likes_count: totalLikes, updated_at: new Date().toISOString() })
    .eq('id', postId);

  if (updateError) throw updateError;

  await executeSql('UPDATE posts SET likesCount = ?, updatedAt = ? WHERE id = ?', [
    totalLikes,
    Date.now(),
    postId,
  ]);
}

async function upsertPostLocal(post: Post): Promise<void> {
  await executeSql(
    `INSERT OR REPLACE INTO posts (
      id, userId, caption, imageUrl, likesCount, commentsCount, location, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      post.id,
      post.userId,
      post.caption,
      post.imageUrl,
      post.likesCount,
      post.commentsCount,
      post.location,
      post.createdAt,
      post.updatedAt,
    ]
  );
}

async function ensureLocalUserForPost(userId: string): Promise<void> {
  const now = Date.now();
  const localUser = await queryDatabaseOne<{ id: string }>('SELECT id FROM users WHERE id = ?', [
    userId,
  ]);
  if (localUser?.id) return;

  const online = await hasInternetConnection();
  let user: User | null = null;

  if (online) {
    try {
      user = await getUserById(userId);
    } catch {
      user = null;
    }
  }

  const safeUser = user ?? buildFallbackUser(userId);
  await executeSql(
    `INSERT OR IGNORE INTO users (
      id, username, email, displayName, bio, profileImageUrl,
      followersCount, followingCount, postsCount, isVerified, isPrivate,
      website, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      safeUser.id,
      safeUser.username,
      safeUser.email,
      safeUser.displayName,
      safeUser.bio,
      safeUser.profileImageUrl,
      safeUser.followersCount,
      safeUser.followingCount,
      safeUser.postsCount,
      safeUser.isVerified ? 1 : 0,
      safeUser.isPrivate ? 1 : 0,
      safeUser.website,
      safeUser.createdAt || now,
      safeUser.updatedAt || now,
    ]
  );
}

async function upsertRemotePostsLocal(posts: Post[]): Promise<void> {
  for (const post of posts) {
    await upsertPostLocal(post);
  }
}

async function getLocalPostById(postId: string): Promise<Post | null> {
  const row = await queryDatabaseOne<LocalPostRow>('SELECT * FROM posts WHERE id = ?', [postId]);
  return row ? toLocalPost(row) : null;
}

async function getLocalPostsByUsers(
  userIds: string[],
  limit: number,
  offset: number
): Promise<Post[]> {
  if (userIds.length === 0) return [];

  const placeholders = userIds.map(() => '?').join(', ');
  const rows = await queryDatabase<LocalPostRow>(
    `SELECT * FROM posts
     WHERE userId IN (${placeholders})
     ORDER BY createdAt DESC
     LIMIT ? OFFSET ?`,
    [...userIds, limit, offset]
  );

  return rows.map(toLocalPost);
}

async function getLocalPosts(limit: number, offset: number): Promise<Post[]> {
  const rows = await queryDatabase<LocalPostRow>(
    `SELECT * FROM posts
     ORDER BY createdAt DESC
     LIMIT ? OFFSET ?`,
    [limit, offset]
  );

  return rows.map(toLocalPost);
}

async function upsertLocalUsers(users: User[]): Promise<void> {
  for (const user of users) {
    await executeSql(
      `INSERT OR REPLACE INTO users (
        id, username, email, displayName, bio, profileImageUrl,
        followersCount, followingCount, postsCount, isVerified, isPrivate,
        website, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        user.id,
        user.username,
        user.email,
        user.displayName,
        user.bio,
        user.profileImageUrl,
        user.followersCount,
        user.followingCount,
        user.postsCount,
        user.isVerified ? 1 : 0,
        user.isPrivate ? 1 : 0,
        user.website,
        user.createdAt,
        user.updatedAt,
      ]
    );
  }
}

async function getLocalUsersMap(userIds: string[]): Promise<Map<string, User>> {
  if (userIds.length === 0) return new Map();
  const placeholders = userIds.map(() => '?').join(', ');
  const rows = await queryDatabase<LocalUserRow>(
    `SELECT * FROM users WHERE id IN (${placeholders})`,
    userIds
  );

  const map = new Map<string, User>();
  for (const row of rows) {
    const user = toUserFromLocal(row);
    map.set(user.id, user);
  }
  return map;
}

async function fetchRemoteUsersMap(userIds: string[]): Promise<Map<string, User>> {
  if (userIds.length === 0) return new Map();

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .in('id', userIds)
    .returns<ProfileRow[]>();

  if (error) throw error;
  const users = (data ?? []).map(toUserFromProfile);
  await upsertLocalUsers(users);

  const map = new Map<string, User>();
  for (const user of users) {
    map.set(user.id, user);
  }
  return map;
}

async function enqueuePendingPostSync(postId: string, reason?: string): Promise<void> {
  const now = Date.now();
  await executeSql(
    `INSERT OR REPLACE INTO pending_post_sync (
      postId, retryCount, lastError, enqueuedAt, updatedAt
    ) VALUES (?, COALESCE((SELECT retryCount FROM pending_post_sync WHERE postId = ?), 0), ?,
              COALESCE((SELECT enqueuedAt FROM pending_post_sync WHERE postId = ?), ?), ?)
    `,
    [postId, postId, reason ?? '', postId, now, now]
  );
}

async function clearPendingPostSync(postId: string): Promise<void> {
  await executeSql('DELETE FROM pending_post_sync WHERE postId = ?', [postId]);
}

async function updatePendingPostSyncError(postId: string, message: string): Promise<void> {
  await executeSql(
    `UPDATE pending_post_sync
     SET retryCount = retryCount + 1,
         lastError = ?,
         updatedAt = ?
     WHERE postId = ?`,
    [message, Date.now(), postId]
  );
}

async function getPendingPostSync(limit: number): Promise<PendingPostSyncRow[]> {
  return queryDatabase<PendingPostSyncRow>(
    `SELECT * FROM pending_post_sync
     ORDER BY enqueuedAt ASC
     LIMIT ?`,
    [limit]
  );
}

async function isPostPendingSync(postId: string): Promise<boolean> {
  const row = await queryDatabaseOne<{ postId: string }>(
    'SELECT postId FROM pending_post_sync WHERE postId = ? LIMIT 1',
    [postId]
  );
  return Boolean(row?.postId);
}

function buildPendingActionKey(
  actionType: PendingPostActionType,
  postId: string,
  userId: string
): string {
  return `${actionType}:${postId}:${userId}`;
}

function getOppositeActionType(actionType: PendingPostActionType): PendingPostActionType | null {
  if (actionType === 'like') return 'unlike';
  if (actionType === 'unlike') return 'like';
  if (actionType === 'save') return 'unsave';
  if (actionType === 'unsave') return 'save';
  return null;
}

async function enqueuePendingPostAction(
  actionType: PendingPostActionType,
  postId: string,
  userId: string,
  reason?: string
): Promise<void> {
  const now = Date.now();
  const actionKey = buildPendingActionKey(actionType, postId, userId);
  const opposite = getOppositeActionType(actionType);

  if (opposite) {
    await executeSql('DELETE FROM pending_post_action_sync WHERE actionKey = ?', [
      buildPendingActionKey(opposite, postId, userId),
    ]);
  }

  await executeSql(
    `INSERT OR REPLACE INTO pending_post_action_sync (
      actionKey, actionType, postId, userId, retryCount, lastError, enqueuedAt, updatedAt
    ) VALUES (
      ?, ?, ?, ?,
      COALESCE((SELECT retryCount FROM pending_post_action_sync WHERE actionKey = ?), 0),
      ?,
      COALESCE((SELECT enqueuedAt FROM pending_post_action_sync WHERE actionKey = ?), ?),
      ?
    )`,
    [actionKey, actionType, postId, userId, actionKey, reason ?? '', actionKey, now, now]
  );
}

async function clearPendingPostAction(actionKey: string): Promise<void> {
  await executeSql('DELETE FROM pending_post_action_sync WHERE actionKey = ?', [actionKey]);
}

async function updatePendingPostActionError(actionKey: string, message: string): Promise<void> {
  await executeSql(
    `UPDATE pending_post_action_sync
     SET retryCount = retryCount + 1,
         lastError = ?,
         updatedAt = ?
     WHERE actionKey = ?`,
    [message, Date.now(), actionKey]
  );
}

async function getPendingPostActions(limit: number): Promise<PendingPostActionSyncRow[]> {
  return queryDatabase<PendingPostActionSyncRow>(
    `SELECT * FROM pending_post_action_sync
     ORDER BY enqueuedAt ASC
     LIMIT ?`,
    [limit]
  );
}

async function syncPendingPostActions(limit: number = 50): Promise<number> {
  const pending = await getPendingPostActions(limit);
  let synced = 0;

  for (const item of pending) {
    try {
      if (item.actionType === 'like') {
        const { error } = await supabase.from('post_likes').upsert(
          {
            post_id: item.postId,
            user_id: item.userId,
            created_at: new Date().toISOString(),
          },
          {
            onConflict: 'post_id,user_id',
            ignoreDuplicates: true,
          }
        );
        if (error) throw error;
        await syncRemotePostLikesCount(item.postId);
      }

      if (item.actionType === 'unlike') {
        const { error } = await supabase
          .from('post_likes')
          .delete()
          .eq('post_id', item.postId)
          .eq('user_id', item.userId);
        if (error) throw error;
        await syncRemotePostLikesCount(item.postId);
      }

      if (item.actionType === 'save') {
        const { error } = await supabase.from('saved_posts').upsert(
          {
            post_id: item.postId,
            user_id: item.userId,
            created_at: new Date().toISOString(),
          },
          {
            onConflict: 'post_id,user_id',
            ignoreDuplicates: true,
          }
        );
        if (error) throw error;
      }

      if (item.actionType === 'unsave') {
        const { error } = await supabase
          .from('saved_posts')
          .delete()
          .eq('post_id', item.postId)
          .eq('user_id', item.userId);
        if (error) throw error;
      }

      await clearPendingPostAction(item.actionKey);
      synced += 1;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Error sincronizando accion pendiente';
      await updatePendingPostActionError(item.actionKey, message);
    }
  }

  return synced;
}

async function pushPostToRemote(post: Post): Promise<void> {
  const remoteUrl = await uploadPostImageIfNeeded(post.userId, post.imageUrl);

  const { error } = await supabase.from('posts').upsert(
    {
      id: post.id,
      user_id: post.userId,
      caption: post.caption,
      image_url: remoteUrl,
      likes_count: post.likesCount,
      comments_count: post.commentsCount,
      location: post.location,
      created_at: new Date(post.createdAt).toISOString(),
      updated_at: new Date(post.updatedAt).toISOString(),
    },
    { onConflict: 'id' }
  );

  if (error) throw error;

  if (remoteUrl !== post.imageUrl) {
    await executeSql('UPDATE posts SET imageUrl = ?, updatedAt = ? WHERE id = ?', [
      remoteUrl,
      Date.now(),
      post.id,
    ]);
  }
}

async function ensureUserPostsCountSynced(userId: string): Promise<void> {
  try {
    await updateUserPostsCount(userId, 1);
  } catch {
    // Si falla el contador, no bloqueamos la sincronización del post.
  }
}

async function hasInternetConnection(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    return Boolean(state.isConnected && state.isInternetReachable !== false);
  } catch {
    return false;
  }
}

async function buildLocalFeed(
  limit: number,
  offset: number,
  currentUserId?: string
): Promise<PostWithUser[]> {
  const posts = await getLocalPosts(limit, offset);
  const userIds = Array.from(new Set(posts.map((post) => post.userId)));
  const localUsers = await getLocalUsersMap(userIds);
  let likedSet = new Set<string>();
  let savedSet = new Set<string>();

  if (currentUserId) {
    const localMaps = await getLocalLikeAndSaveMaps(
      posts.map((p) => p.id),
      currentUserId
    );
    likedSet = localMaps.likedSet;
    savedSet = localMaps.savedSet;
  }

  const result: PostWithUser[] = [];

  for (const post of posts) {
    result.push({
      ...post,
      user: localUsers.get(post.userId) ?? buildFallbackUser(post.userId),
      isLiked: likedSet.has(post.id),
      isSaved: savedSet.has(post.id),
    });
  }

  return result;
}

export async function getLocalFeedPosts(
  limit: number = 20,
  offset: number = 0
): Promise<PostWithUser[]> {
  return buildLocalFeed(limit, offset);
}

export async function synchronizePendingPosts(limit: number = 10): Promise<number> {
  const online = await hasInternetConnection();
  if (!online) return 0;

  const pending = await getPendingPostSync(limit);
  let syncedPosts = 0;

  for (const item of pending) {
    try {
      const post = await getLocalPostById(item.postId);
      if (!post) {
        await clearPendingPostSync(item.postId);
        continue;
      }

      await pushPostToRemote(post);
      await clearPendingPostSync(item.postId);
      await ensureUserPostsCountSynced(post.userId);
      syncedPosts += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error sincronizando post';
      await updatePendingPostSyncError(item.postId, message);
    }
  }

  const syncedActions = await syncPendingPostActions(limit * 4);
  return syncedPosts + syncedActions;
}

/**
 * Obtiene un post por ID
 */
export async function getPostById(postId: string): Promise<Post | null> {
  try {
    const { data, error } = await supabase
      .from('posts')
      .select('*')
      .eq('id', postId)
      .maybeSingle<PostRow>();

    if (error) throw error;
    if (data) {
      const mapped = toPost(data);
      await upsertPostLocal(mapped);
      return mapped;
    }
  } catch {
    // Si no hay internet, usamos el cache local.
  }

  return getLocalPostById(postId);
}

/**
 * Obtiene un post con información del usuario
 */
export async function getPostWithUser(
  postId: string,
  currentUserId: string
): Promise<PostWithUser | null> {
  const post = await getPostById(postId);
  if (!post) return null;

  const user = await getUserById(post.userId);
  if (!user) return null;

  const [isLiked, isSaved] = await Promise.all([
    isPostLiked(postId, currentUserId),
    isPostSaved(postId, currentUserId),
  ]);

  return {
    ...post,
    user,
    isLiked,
    isSaved,
  };
}

/**
 * Crea un nuevo post
 */
export async function createPost(post: Post): Promise<CreatePostSyncResult> {
  if (!isDatabaseReady()) {
    throw new Error('La base de datos no está lista. Por favor espera un momento e intenta nuevamente.');
  }

  const stableImageUrl = await persistPostImageIfNeeded(post.userId, post.id, post.imageUrl);
  const localPost: Post = {
    ...post,
    imageUrl: stableImageUrl,
    updatedAt: Date.now(),
  };

  await ensureLocalUserForPost(localPost.userId);
  await upsertPostLocal(localPost);

  await enqueuePendingPostSync(localPost.id, 'Pendiente de sincronizacion');

  const isOnline = await hasInternetConnection();
  if (!isOnline) {
    const reason = 'Sin conexion a internet';
    await enqueuePendingPostSync(localPost.id, reason);
    return {
      syncStatus: 'queued',
      reason,
    };
  }

  try {
    await withTimeout(synchronizePendingPosts(1), CREATE_POST_SYNC_TIMEOUT_MS);
    const stillPending = await isPostPendingSync(localPost.id);
    if (!stillPending) {
      return {
        syncStatus: 'synced',
      };
    }
  } catch {
    // No bloqueamos el flujo: queda en cola y sincroniza luego.
  }

  return {
    syncStatus: 'queued',
    reason: 'Se guardo localmente y se sincronizara en segundo plano',
  };
}

/**
 * Actualiza un post
 */
export async function updatePost(postId: string, updates: Partial<Post>): Promise<void> {
  const localFields: string[] = ['updatedAt = ?'];
  const localValues: (string | number)[] = [Date.now()];
  const payload: Record<string, string | number> = {
    updated_at: new Date().toISOString(),
  };

  if (updates.caption !== undefined) {
    payload.caption = updates.caption;
    localFields.push('caption = ?');
    localValues.push(updates.caption);
  }
  if (updates.location !== undefined) {
    payload.location = updates.location;
    localFields.push('location = ?');
    localValues.push(updates.location);
  }
  if (updates.likesCount !== undefined) {
    payload.likes_count = updates.likesCount;
    localFields.push('likesCount = ?');
    localValues.push(updates.likesCount);
  }
  if (updates.commentsCount !== undefined) {
    payload.comments_count = updates.commentsCount;
    localFields.push('commentsCount = ?');
    localValues.push(updates.commentsCount);
  }

  await executeSql(`UPDATE posts SET ${localFields.join(', ')} WHERE id = ?`, [
    ...localValues,
    postId,
  ]);

  try {
    const { error } = await supabase.from('posts').update(payload).eq('id', postId);
    if (error) throw error;
  } catch (error) {
    console.warn('No se pudo sincronizar la edición del post en Supabase:', error);
  }
}

/**
 * Deleta un post
 */
export async function deletePost(postId: string): Promise<void> {
  const post = await getPostById(postId);

  await executeSql('DELETE FROM posts WHERE id = ?', [postId]);

  try {
    const { error } = await supabase.from('posts').delete().eq('id', postId);
    if (error) throw error;
  } catch (error) {
    console.warn('No se pudo sincronizar la eliminación del post en Supabase:', error);
  }

  if (post) {
    await updateUserPostsCount(post.userId, -1);
  }
}

/**
 * Obtiene el feed de posts de los usuarios que sigue
 */
export async function getFeedPosts(
  userId: string,
  limit: number = 20,
  offset: number = 0
): Promise<PostWithUser[]> {
  const online = await hasInternetConnection();
  if (!online) {
    return buildLocalFeed(limit, offset, userId);
  }

  try {
    await synchronizePendingPosts();
  } catch {
    // Sync best-effort.
  }

  let remotePosts: Post[] = [];
  try {
    const { data: postRows, error } = await supabase
      .from('posts')
      .select('*')
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1)
      .returns<PostRow[]>();

    if (!error) {
      remotePosts = (postRows ?? []).map(toPost);
      await upsertRemotePostsLocal(remotePosts);
    }
  } catch {
    // Offline: seguimos con posts locales.
  }

  const localPosts = await getLocalPosts(limit, offset);
  const mergedById = new Map<string, Post>();

  for (const post of [...remotePosts, ...localPosts]) {
    const existing = mergedById.get(post.id);
    if (!existing || post.updatedAt > existing.updatedAt) {
      mergedById.set(post.id, post);
    }
  }

  const mergedPosts = Array.from(mergedById.values())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit);

  const userIds = Array.from(new Set(mergedPosts.map((post) => post.userId)));
  let remoteUsersMap = new Map<string, User>();
  let localUsersMap = new Map<string, User>();
  try {
    remoteUsersMap = await fetchRemoteUsersMap(userIds);
  } catch {
    remoteUsersMap = new Map();
  }
  try {
    localUsersMap = await getLocalUsersMap(userIds);
  } catch {
    localUsersMap = new Map();
  }

  let likedSet = new Set<string>();
  let savedSet = new Set<string>();
  try {
    const maps = await getLikeAndSaveMaps(
      mergedPosts.map((p) => p.id),
      userId
    );
    likedSet = maps.likedSet;
    savedSet = maps.savedSet;
  } catch {
    const localMaps = await getLocalLikeAndSaveMaps(
      mergedPosts.map((p) => p.id),
      userId
    );
    likedSet = localMaps.likedSet;
    savedSet = localMaps.savedSet;
  }

  const result: PostWithUser[] = [];
  for (const post of mergedPosts) {
    result.push({
      ...post,
      user:
        remoteUsersMap.get(post.userId) ??
        localUsersMap.get(post.userId) ??
        buildFallbackUser(post.userId),
      isLiked: likedSet.has(post.id),
      isSaved: savedSet.has(post.id),
    });
  }

  return result;
}

/**
 * Obtiene los posts de un usuario específico
 */
export async function getUserPosts(
  userId: string,
  currentUserId: string,
  limit: number = 20,
  offset: number = 0
): Promise<PostWithUser[]> {
  const online = await hasInternetConnection();
  if (!online) {
    const localPosts = await getLocalPostsByUsers([userId], limit, offset);
    const localUser = buildFallbackUser(userId);
    const localMaps = await getLocalLikeAndSaveMaps(
      localPosts.map((post) => post.id),
      currentUserId
    );
    return localPosts.map((post) => ({
      ...post,
      user: localUser,
      isLiked: localMaps.likedSet.has(post.id),
      isSaved: localMaps.savedSet.has(post.id),
    }));
  }

  let posts: Post[] = [];
  try {
    const { data: postRows, error } = await supabase
      .from('posts')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1)
      .returns<PostRow[]>();

    if (!error) {
      posts = (postRows ?? []).map(toPost);
      await upsertRemotePostsLocal(posts);
    }
  } catch {
    posts = [];
  }

  if (posts.length === 0) {
    posts = await getLocalPostsByUsers([userId], limit, offset);
  }

  let user: User | null = null;
  try {
    user = await getUserById(userId);
  } catch {
    user = null;
  }

  const hydratedUser = user ?? buildFallbackUser(userId);
  const postIds = posts.map((p) => p.id);
  let likedSet = new Set<string>();
  let savedSet = new Set<string>();

  try {
    const maps = await getLikeAndSaveMaps(postIds, currentUserId);
    likedSet = maps.likedSet;
    savedSet = maps.savedSet;
  } catch {
    const localMaps = await getLocalLikeAndSaveMaps(postIds, currentUserId);
    likedSet = localMaps.likedSet;
    savedSet = localMaps.savedSet;
  }

  return posts.map((post) => ({
    ...post,
    user: hydratedUser,
    isLiked: likedSet.has(post.id),
    isSaved: savedSet.has(post.id),
  }));
}

/**
 * Obtiene los posts guardados de un usuario
 */
export async function getSavedPosts(
  userId: string,
  limit: number = 20,
  offset: number = 0
): Promise<PostWithUser[]> {
  try {
    const { data: savedRows, error: savedError } = await supabase
      .from('saved_posts')
      .select('post_id')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (savedError) throw savedError;

    const postIds = (savedRows ?? []).map((row) => row.post_id as string);
    if (postIds.length === 0) return [];

    const { data: postRows, error } = await supabase
      .from('posts')
      .select('*')
      .in('id', postIds)
      .returns<PostRow[]>();

    if (error) throw error;

    const savedSet = new Set(postIds);
    const posts = (postRows ?? []).map(toPost);

    const result: PostWithUser[] = [];
    for (const post of posts) {
      const user = await getUserById(post.userId);
      if (!user) continue;

      const liked = await isPostLiked(post.id, userId);
      result.push({
        ...post,
        user,
        isLiked: liked,
        isSaved: savedSet.has(post.id),
      });
    }

    return result;
  } catch {
    const savedRows = await queryDatabase<{ postId: string }>(
      `SELECT postId FROM saved_posts
       WHERE userId = ?
       ORDER BY createdAt DESC
       LIMIT ? OFFSET ?`,
      [userId, limit, offset]
    );

    const postIds = savedRows.map((row) => row.postId);
    if (postIds.length === 0) return [];

    const allLocalRows = await queryDatabase<LocalPostRow>(
      `SELECT * FROM posts
       WHERE id IN (${postIds.map(() => '?').join(', ')})`,
      postIds
    );

    const localById = new Map(allLocalRows.map((row) => [row.id, toLocalPost(row)]));
    const localSavedSet = new Set(postIds);

    const result: PostWithUser[] = [];
    for (const postId of postIds) {
      const post = localById.get(postId);
      if (!post) continue;
      const user =
        (await getLocalUsersMap([post.userId])).get(post.userId) ?? buildFallbackUser(post.userId);
      result.push({
        ...post,
        user,
        isLiked: await hasLocalPostLike(post.id, userId),
        isSaved: localSavedSet.has(post.id),
      });
    }

    return result;
  }
}

/**
 * Actualiza el contador de likes de un post
 */
export async function updatePostLikesCount(postId: string, delta: number): Promise<void> {
  const post = await getPostById(postId);
  if (!post) return;
  await updatePost(postId, { likesCount: Math.max(0, post.likesCount + delta) });
}

/**
 * Actualiza el contador de comentarios de un post
 */
export async function updatePostCommentsCount(postId: string, delta: number): Promise<void> {
  const post = await getPostById(postId);
  if (!post) return;
  await updatePost(postId, { commentsCount: Math.max(0, post.commentsCount + delta) });
}

/**
 * Le gusta un post
 */
export async function likePost(postId: string, userId: string): Promise<void> {
  const alreadyLikedLocal = await hasLocalPostLike(postId, userId);
  if (!alreadyLikedLocal) {
    await executeSql(
      `INSERT OR IGNORE INTO post_likes (postId, userId, createdAt)
       VALUES (?, ?, ?)`,
      [postId, userId, Date.now()]
    );
    await updateLocalPostLikesCount(postId, 1);
  }

  const online = await hasInternetConnection();
  if (!online) {
    await enqueuePendingPostAction('like', postId, userId, 'Sin conexion para like');
    return;
  }

  try {
    const { error } = await supabase.from('post_likes').upsert(
      {
        post_id: postId,
        user_id: userId,
        created_at: new Date().toISOString(),
      },
      {
        onConflict: 'post_id,user_id',
        ignoreDuplicates: true,
      }
    );

    if (error) throw error;

    await syncRemotePostLikesCount(postId);
    await clearPendingPostAction(buildPendingActionKey('like', postId, userId));
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'No se pudo sincronizar like';
    await enqueuePendingPostAction('like', postId, userId, reason);
  }
}

/**
 * Deja de gustar un post
 */
export async function unlikePost(postId: string, userId: string): Promise<void> {
  const hadLocalLike = await hasLocalPostLike(postId, userId);
  await executeSql('DELETE FROM post_likes WHERE postId = ? AND userId = ?', [postId, userId]);
  if (hadLocalLike) {
    await updateLocalPostLikesCount(postId, -1);
  }

  const online = await hasInternetConnection();
  if (!online) {
    await enqueuePendingPostAction('unlike', postId, userId, 'Sin conexion para unlike');
    return;
  }

  try {
    const { error } = await supabase
      .from('post_likes')
      .delete()
      .eq('post_id', postId)
      .eq('user_id', userId);

    if (error) throw error;

    await syncRemotePostLikesCount(postId);
    await clearPendingPostAction(buildPendingActionKey('unlike', postId, userId));
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'No se pudo sincronizar unlike';
    await enqueuePendingPostAction('unlike', postId, userId, reason);
  }
}

/**
 * Verifica si un usuario le gusta un post
 */
export async function isPostLiked(postId: string, userId: string): Promise<boolean> {
  try {
    const { count, error } = await supabase
      .from('post_likes')
      .select('*', { count: 'exact', head: true })
      .eq('post_id', postId)
      .eq('user_id', userId);

    if (error) throw error;
    return (count ?? 0) > 0;
  } catch {
    return hasLocalPostLike(postId, userId);
  }
}

/**
 * Obtiene los usuarios que le gustan un post
 */
export async function getPostLikes(postId: string, limit: number = 20, offset: number = 0) {
  const { data, error } = await supabase
    .from('post_likes')
    .select('user_id, created_at')
    .eq('post_id', postId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)
    .returns<PostLikeRow[]>();

  if (error) throw error;

  return (data ?? []).map((row) => ({
    userId: row.user_id,
    createdAt: toMillis(row.created_at),
  }));
}

/**
 * Guarda un post
 */
export async function savePost(postId: string, userId: string): Promise<void> {
  const alreadySavedLocal = await hasLocalSavedPost(postId, userId);
  if (!alreadySavedLocal) {
    await executeSql(
      `INSERT OR IGNORE INTO saved_posts (postId, userId, createdAt)
       VALUES (?, ?, ?)`,
      [postId, userId, Date.now()]
    );
  }

  const online = await hasInternetConnection();
  if (!online) {
    await enqueuePendingPostAction('save', postId, userId, 'Sin conexion para guardar');
    return;
  }

  try {
    const { error } = await supabase.from('saved_posts').upsert(
      {
        post_id: postId,
        user_id: userId,
        created_at: new Date().toISOString(),
      },
      {
        onConflict: 'post_id,user_id',
        ignoreDuplicates: true,
      }
    );

    if (error) throw error;
    await clearPendingPostAction(buildPendingActionKey('save', postId, userId));
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'No se pudo sincronizar guardado';
    await enqueuePendingPostAction('save', postId, userId, reason);
  }
}

/**
 * Quita de guardados un post
 */
export async function unsavePost(postId: string, userId: string): Promise<void> {
  await executeSql('DELETE FROM saved_posts WHERE postId = ? AND userId = ?', [postId, userId]);

  const online = await hasInternetConnection();
  if (!online) {
    await enqueuePendingPostAction('unsave', postId, userId, 'Sin conexion para quitar guardado');
    return;
  }

  try {
    const { error } = await supabase
      .from('saved_posts')
      .delete()
      .eq('post_id', postId)
      .eq('user_id', userId);

    if (error) throw error;
    await clearPendingPostAction(buildPendingActionKey('unsave', postId, userId));
  } catch (error) {
    const reason =
      error instanceof Error ? error.message : 'No se pudo sincronizar quitar guardado';
    await enqueuePendingPostAction('unsave', postId, userId, reason);
  }
}

/**
 * Verifica si un post está guardado
 */
export async function isPostSaved(postId: string, userId: string): Promise<boolean> {
  try {
    const { count, error } = await supabase
      .from('saved_posts')
      .select('*', { count: 'exact', head: true })
      .eq('post_id', postId)
      .eq('user_id', userId);

    if (error) throw error;
    return (count ?? 0) > 0;
  } catch {
    return hasLocalSavedPost(postId, userId);
  }
}

/**
 * Busca posts por caption o location
 */
export async function searchPosts(query: string, limit: number = 20): Promise<Post[]> {
  try {
    const { data, error } = await supabase
      .from('posts')
      .select('*')
      .or(`caption.ilike.%${query}%,location.ilike.%${query}%`)
      .order('created_at', { ascending: false })
      .limit(limit)
      .returns<PostRow[]>();

    if (!error) {
      const posts = (data ?? []).map(toPost);
      await upsertRemotePostsLocal(posts);
      return posts;
    }
  } catch {
    // Offline fallback.
  }

  const localRows = await queryDatabase<LocalPostRow>(
    `SELECT * FROM posts
     WHERE caption LIKE ? OR location LIKE ?
     ORDER BY createdAt DESC
     LIMIT ?`,
    [`%${query}%`, `%${query}%`, limit]
  );
  return localRows.map(toLocalPost);
}
