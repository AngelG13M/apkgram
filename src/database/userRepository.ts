/**
 * Repositorio de Usuarios usando Supabase
 */

import type { User as SupabaseAuthUser } from '@supabase/supabase-js';
import { User, UserProfile } from '../types';
import { supabase } from '../lib/supabase';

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

const toMillis = (value?: string | null): number => {
  if (!value) return Date.now();
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Date.now() : parsed;
};

const toUser = (row: ProfileRow): User => ({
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

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function buildProfileFromAuthUser(
  authUser: SupabaseAuthUser,
  overrides?: Partial<Pick<User, 'username' | 'displayName' | 'email'>>
): User {
  const metadata = authUser.user_metadata ?? {};
  const email = overrides?.email ?? authUser.email ?? '';
  const usernameFromEmail = email.split('@')[0] || `user_${authUser.id.slice(0, 6)}`;

  return {
    id: authUser.id,
    username: overrides?.username ?? metadata.username ?? usernameFromEmail,
    email,
    displayName:
      overrides?.displayName ?? metadata.displayName ?? metadata.display_name ?? usernameFromEmail,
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
  };
}

export async function ensureUserProfile(
  authUser: SupabaseAuthUser,
  overrides?: Partial<Pick<User, 'username' | 'displayName' | 'email'>>
): Promise<User> {
  const existing = await getUserById(authUser.id);
  if (existing) return existing;

  const profile = buildProfileFromAuthUser(authUser, overrides);

  try {
    await createUser(profile);
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : '';
    if (!message.includes('duplicate') && !message.includes('already')) {
      throw error;
    }
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const hydrated = await getUserById(authUser.id);
    if (hydrated) return hydrated;
    await delay(200 * (attempt + 1));
  }

  return profile;
}

/**
 * Obtiene un usuario por ID
 */
export async function getUserById(userId: string): Promise<User | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle<ProfileRow>();

  if (error) throw error;
  return data ? toUser(data) : null;
}

/**
 * Obtiene un usuario por username
 */
export async function getUserByUsername(username: string): Promise<User | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('username', username)
    .maybeSingle<ProfileRow>();

  if (error) throw error;
  return data ? toUser(data) : null;
}

/**
 * Obtiene un usuario por email
 */
export async function getUserByEmail(email: string): Promise<User | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('email', email)
    .maybeSingle<ProfileRow>();

  if (error) throw error;
  return data ? toUser(data) : null;
}

/**
 * Obtiene el perfil completo de un usuario incluyendo estado de seguimiento
 */
export async function getUserProfile(
  userId: string,
  currentUserId: string
): Promise<UserProfile | null> {
  const user = await getUserById(userId);
  if (!user) return null;

  const isFollowing = await isUserFollowing(currentUserId, userId);
  const isFollowedBy = await isUserFollowing(userId, currentUserId);
  const mutualFollowersCount = await getMutualFollowersCount(userId, currentUserId);

  return {
    ...user,
    isFollowing,
    isFollowedBy,
    mutualFollowersCount,
  };
}

/**
 * Crea un nuevo usuario
 */
export async function createUser(user: User): Promise<void> {
  const { error } = await supabase.from('profiles').upsert({
    id: user.id,
    username: user.username,
    email: user.email,
    display_name: user.displayName,
    bio: user.bio,
    profile_image_url: user.profileImageUrl,
    followers_count: user.followersCount,
    following_count: user.followingCount,
    posts_count: user.postsCount,
    is_verified: user.isVerified,
    is_private: user.isPrivate,
    website: user.website,
    created_at: new Date(user.createdAt).toISOString(),
    updated_at: new Date(user.updatedAt).toISOString(),
  });

  if (error) throw error;
}

/**
 * Actualiza un usuario
 */
export async function updateUser(userId: string, updates: Partial<User>): Promise<void> {
  const payload: Record<string, string | number | boolean> = {
    updated_at: new Date().toISOString(),
  };

  if (updates.bio !== undefined) payload.bio = updates.bio;
  if (updates.displayName !== undefined) payload.display_name = updates.displayName;
  if (updates.profileImageUrl !== undefined) payload.profile_image_url = updates.profileImageUrl;
  if (updates.website !== undefined) payload.website = updates.website;
  if (updates.isPrivate !== undefined) payload.is_private = updates.isPrivate;
  if (updates.isVerified !== undefined) payload.is_verified = updates.isVerified;
  if (updates.followersCount !== undefined) payload.followers_count = updates.followersCount;
  if (updates.followingCount !== undefined) payload.following_count = updates.followingCount;
  if (updates.postsCount !== undefined) payload.posts_count = updates.postsCount;

  const { error } = await supabase.from('profiles').update(payload).eq('id', userId);
  if (error) throw error;
}

/**
 * Actualiza el contador de seguidores de un usuario
 */
export async function updateUserFollowersCount(userId: string, delta: number): Promise<void> {
  const user = await getUserById(userId);
  if (!user) return;
  await updateUser(userId, { followersCount: Math.max(0, user.followersCount + delta) });
}

/**
 * Actualiza el contador de seguimiento de un usuario
 */
export async function updateUserFollowingCount(userId: string, delta: number): Promise<void> {
  const user = await getUserById(userId);
  if (!user) return;
  await updateUser(userId, { followingCount: Math.max(0, user.followingCount + delta) });
}

/**
 * Actualiza el contador de posts de un usuario
 */
export async function updateUserPostsCount(userId: string, delta: number): Promise<void> {
  const user = await getUserById(userId);
  if (!user) return;
  await updateUser(userId, { postsCount: Math.max(0, user.postsCount + delta) });
}

/**
 * Deleta un usuario
 */
export async function deleteUser(userId: string): Promise<void> {
  const { error } = await supabase.from('profiles').delete().eq('id', userId);
  if (error) throw error;
}

/**
 * Busca usuarios por username o displayName
 */
export async function searchUsers(query: string, limit: number = 20): Promise<User[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .or(`username.ilike.%${query}%,display_name.ilike.%${query}%`)
    .order('followers_count', { ascending: false })
    .limit(limit)
    .returns<ProfileRow[]>();

  if (error) throw error;
  return (data ?? []).map(toUser);
}

/**
 * Obtiene usuarios sugeridos (no seguidos)
 */
export async function getSuggestedUsers(userId: string, limit: number = 20): Promise<User[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .neq('id', userId)
    .order('followers_count', { ascending: false })
    .limit(limit)
    .returns<ProfileRow[]>();

  if (error) throw error;
  return (data ?? []).map(toUser);
}

/**
 * Verifica si un usuario sigue a otro
 */
export async function isUserFollowing(followerId: string, followingId: string): Promise<boolean> {
  const { count, error } = await supabase
    .from('user_follows')
    .select('*', { count: 'exact', head: true })
    .eq('follower_id', followerId)
    .eq('following_id', followingId);

  if (error) throw error;
  return (count ?? 0) > 0;
}

/**
 * Obtiene la lista de seguidores de un usuario
 */
export async function getFollowers(
  userId: string,
  limit: number = 50,
  offset: number = 0
): Promise<User[]> {
  const { data, error } = await supabase
    .from('user_follows')
    .select('follower_id')
    .eq('following_id', userId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) throw error;
  const ids = (data ?? []).map((item) => item.follower_id as string);
  if (ids.length === 0) return [];

  const { data: users, error: usersError } = await supabase
    .from('profiles')
    .select('*')
    .in('id', ids)
    .returns<ProfileRow[]>();

  if (usersError) throw usersError;
  return (users ?? []).map(toUser);
}

/**
 * Obtiene la lista de usuarios que sigue
 */
export async function getFollowing(
  userId: string,
  limit: number = 50,
  offset: number = 0
): Promise<User[]> {
  const { data, error } = await supabase
    .from('user_follows')
    .select('following_id')
    .eq('follower_id', userId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) throw error;
  const ids = (data ?? []).map((item) => item.following_id as string);
  if (ids.length === 0) return [];

  const { data: users, error: usersError } = await supabase
    .from('profiles')
    .select('*')
    .in('id', ids)
    .returns<ProfileRow[]>();

  if (usersError) throw usersError;
  return (users ?? []).map(toUser);
}

/**
 * Sigue a un usuario
 */
export async function followUser(followerId: string, followingId: string): Promise<void> {
  const { error } = await supabase.from('user_follows').insert({
    follower_id: followerId,
    following_id: followingId,
    created_at: new Date().toISOString(),
  });

  if (error) throw error;
}

/**
 * Deja de seguir a un usuario
 */
export async function unfollowUser(followerId: string, followingId: string): Promise<void> {
  const { error } = await supabase
    .from('user_follows')
    .delete()
    .eq('follower_id', followerId)
    .eq('following_id', followingId);

  if (error) throw error;
}

/**
 * Obtiene el conteo de seguidores mutuos
 */
export async function getMutualFollowersCount(userId1: string, userId2: string): Promise<number> {
  const followingUser1 = await getFollowing(userId1, 200, 0);
  const followersUser2 = await getFollowers(userId2, 200, 0);
  const set = new Set(followingUser1.map((u) => u.id));
  return followersUser2.reduce((acc, follower) => acc + (set.has(follower.id) ? 1 : 0), 0);
}

/**
 * Obtiene usuarios que sigue y que lo siguen
 */
export async function getMutualFollowers(userId: string, limit: number = 20): Promise<User[]> {
  const following = await getFollowing(userId, 200, 0);
  const followers = await getFollowers(userId, 200, 0);
  const followerSet = new Set(followers.map((u) => u.id));
  return following.filter((u) => followerSet.has(u.id)).slice(0, limit);
}
