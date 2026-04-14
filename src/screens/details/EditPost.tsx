import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { getPostById, updatePost } from '../../database/postRepository';
import { usePostsStore } from '../../store/postsStore';
import { LoadingSpinner } from '../../components/UI';
import { useAuthStore } from '../../store/authStore';
import type { Post } from '../../types';

const EditPostScreen = ({ route, navigation }: any) => {
  const { postId } = route.params;
  const [post, setPost] = useState<Post | null>(null);
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const user = useAuthStore((state) => state.user);

  const loadPost = useCallback(async () => {
    setIsLoading(true);
    try {
      const postData = await getPostById(postId);
      if (!postData) {
        Alert.alert('Publicación no encontrada', 'No se pudo cargar la publicación.');
        navigation.goBack();
        return;
      }

      if (user && postData.userId !== user.id) {
        Alert.alert('Acción no permitida', 'Solo puedes editar tus propias publicaciones.');
        navigation.goBack();
        return;
      }

      setPost(postData);
      setCaption(postData.caption ?? '');
      setLocation(postData.location ?? '');
    } catch (error) {
      console.error('Error loading post for edit:', error);
      Alert.alert('Error', 'No se pudo cargar la publicación.');
      navigation.goBack();
    } finally {
      setIsLoading(false);
    }
  }, [navigation, postId, user]);

  useEffect(() => {
    loadPost();
  }, [loadPost]);

  const handleSave = useCallback(async () => {
    if (!post || isSaving) return;

    try {
      setIsSaving(true);
      await updatePost(post.id, {
        caption: caption.trim(),
        location: location.trim(),
      });

      await usePostsStore.getState().loadPosts(true);
      navigation.goBack();
    } catch (error) {
      console.error('Error updating post:', error);
      Alert.alert('Error', 'No se pudo guardar los cambios.');
    } finally {
      setIsSaving(false);
    }
  }, [caption, isSaving, location, navigation, post]);

  if (isLoading || isSaving || !post) {
    return <LoadingSpinner />;
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="chevron-back" size={28} color="#000" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Editar publicación</Text>
        <TouchableOpacity onPress={handleSave}>
          <Text style={styles.saveButton}>Guardar</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Image source={{ uri: post.imageUrl }} style={styles.previewImage} />

        <Text style={styles.label}>Descripción</Text>
        <TextInput
          style={styles.captionInput}
          value={caption}
          onChangeText={setCaption}
          placeholder="Escribe una descripción"
          placeholderTextColor="#8e8e8e"
          multiline
        />

        <Text style={styles.label}>Ubicación</Text>
        <TextInput
          style={styles.locationInput}
          value={location}
          onChangeText={setLocation}
          placeholder="Añade una ubicación"
          placeholderTextColor="#8e8e8e"
        />
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 0.5,
    borderBottomColor: '#dbdbdb',
  },
  headerTitle: { fontSize: 16, fontWeight: '600', color: '#000' },
  saveButton: { fontSize: 15, fontWeight: '700', color: '#3797EF' },
  content: { padding: 16, gap: 14 },
  previewImage: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 12,
    backgroundColor: '#efefef',
  },
  label: { fontSize: 14, fontWeight: '600', color: '#000' },
  captionInput: {
    minHeight: 120,
    borderWidth: 1,
    borderColor: '#dbdbdb',
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    color: '#000',
    textAlignVertical: 'top',
  },
  locationInput: {
    borderWidth: 1,
    borderColor: '#dbdbdb',
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    color: '#000',
  },
});

export default EditPostScreen;
