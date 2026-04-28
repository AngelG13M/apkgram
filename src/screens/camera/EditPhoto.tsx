/**
 * Pantalla de Edición de Foto
 */

import React, { useState } from 'react';
import {
  View,
  Image,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Text,
  Dimensions,
  StyleSheet,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { createPost } from '../../database/postRepository';
import { createStory } from '../../database/storyRepository';
import { useAuth } from '../../context/AuthContext';
import { usePosts } from '../../context/PostsContext';
import { useStories } from '../../context/StoriesContext';
import { LoadingSpinner } from '../../components/UI';

const { width } = Dimensions.get('window');

const EditPhotoScreen = ({ route, navigation }: any) => {
  const { imageUri } = route.params;
  const [caption, setCaption] = useState('');
  const [location] = useState('');
  const [publishType, setPublishType] = useState<'post' | 'story'>('post');
  const [isLoading, setIsLoading] = useState(false);
  const { user } = useAuth();
  const { loadPosts } = usePosts();
  const { loadStories } = useStories();

  const handleShare = async () => {
    if (!user) {
      Alert.alert('Sesion requerida', 'Inicia sesion para publicar.');
      return;
    }
    if (isLoading) return;
    if (!imageUri) {
      Alert.alert('Imagen no valida', 'No se encontro la imagen para publicar.');
      return;
    }

    setIsLoading(true);
    try {
      if (publishType === 'story') {
        // Crear historia (expira en 24 horas)
        const story = {
          id: String(Date.now()),
          userId: user.id,
          imageUrl: imageUri,
          text: '',
          backgroundColor: '',
          textColor: '',
          viewsCount: 0,
          expiresAt: Date.now() + 24 * 60 * 60 * 1000, // 24 horas
          createdAt: Date.now(),
        };
        await createStory(story);
        
        // Recargar historias
        loadStories().catch((error) => {
          console.error('Error recargando historias:', error);
        });
        
        Alert.alert('¡Historia publicada!', 'Tu historia se publicó correctamente.');
      } else {
        // Crear post normal
        const post = {
          id: String(Date.now()),
          userId: user.id,
          caption,
          imageUrl: imageUri,
          likesCount: 0,
          commentsCount: 0,
          location,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        await createPost(post);
        
        // Recargar posts
        loadPosts(true).catch((error) => {
          console.error('Error recargando feed tras publicar:', error);
        });
      }
      
      // Navegar al Home tab
      navigation.navigate('AddFeed');
      navigation.getParent()?.navigate('Home');
    } catch (err) {
      console.error('Error sharing:', err);
      const message = err instanceof Error ? err.message : 'No se pudo publicar';
      Alert.alert('Error al publicar', message);
    } finally {
      setIsLoading(false);
    }
  };

  if (isLoading) return <LoadingSpinner />;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="chevron-back" size={28} color="#000" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Nueva publicación</Text>
        <TouchableOpacity onPress={handleShare} disabled={isLoading}>
          <Text style={styles.shareBtn}>Compartir</Text>
        </TouchableOpacity>
      </View>

      <ScrollView>
        {/* Tipo de publicación */}
        <View style={styles.typeSelector}>
          <TouchableOpacity
            style={[styles.typeButton, publishType === 'post' && styles.typeButtonActive]}
            onPress={() => setPublishType('post')}>
            <Ionicons 
              name="grid-outline" 
              size={20} 
              color={publishType === 'post' ? '#3797EF' : '#8e8e8e'} 
            />
            <Text style={[styles.typeText, publishType === 'post' && styles.typeTextActive]}>
              Post
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.typeButton, publishType === 'story' && styles.typeButtonActive]}
            onPress={() => setPublishType('story')}>
            <Ionicons 
              name="flash-outline" 
              size={20} 
              color={publishType === 'story' ? '#3797EF' : '#8e8e8e'} 
            />
            <Text style={[styles.typeText, publishType === 'story' && styles.typeTextActive]}>
              Historia
            </Text>
          </TouchableOpacity>
        </View>
        <View style={styles.divider} />

        {/* Caption row with thumbnail (solo para posts) */}
        {publishType === 'post' && (
          <>
            <View style={styles.captionRow}>
              <Image source={{ uri: imageUri }} style={styles.thumbnail} />
              <TextInput
                style={styles.captionInput}
                placeholder="Escribe un pie de foto..."
                placeholderTextColor="#8e8e8e"
                value={caption}
                onChangeText={setCaption}
                multiline
              />
            </View>
            <View style={styles.divider} />

            {/* Location row */}
            <View style={styles.menuRow}>
              <Text style={styles.menuLabel}>Añadir ubicación</Text>
              <View style={styles.menuRight}>
                {location ? <Text style={styles.menuValue}>{location}</Text> : null}
                <Ionicons name="chevron-forward" size={18} color="#8e8e8e" />
              </View>
            </View>
            <View style={styles.divider} />

            {/* Tag people */}
            <TouchableOpacity style={styles.menuRow}>
              <Text style={styles.menuLabel}>Etiquetar personas</Text>
              <Ionicons name="chevron-forward" size={18} color="#8e8e8e" />
            </TouchableOpacity>
            <View style={styles.divider} />
          </>
        )}

        {/* Historia info */}
        {publishType === 'story' && (
          <>
            <View style={styles.storyInfo}>
              <Ionicons name="information-circle-outline" size={20} color="#8e8e8e" />
              <Text style={styles.storyInfoText}>
                Las historias desaparecen después de 24 horas
              </Text>
            </View>
            <View style={styles.divider} />
          </>
        )}

        {/* Full image preview */}
        <Image source={{ uri: imageUri }} style={styles.preview} resizeMode="cover" />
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
  shareBtn: { fontSize: 15, fontWeight: '700', color: '#3797EF' },
  typeSelector: {
    flexDirection: 'row',
    padding: 14,
    gap: 10,
  },
  typeButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#f5f5f5',
    gap: 8,
  },
  typeButtonActive: {
    backgroundColor: '#e8f4fd',
    borderWidth: 1.5,
    borderColor: '#3797EF',
  },
  typeText: {
    fontSize: 15,
    fontWeight: '500',
    color: '#8e8e8e',
  },
  typeTextActive: {
    color: '#3797EF',
    fontWeight: '600',
  },
  storyInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 10,
    backgroundColor: '#f9f9f9',
  },
  storyInfoText: {
    flex: 1,
    fontSize: 13,
    color: '#8e8e8e',
  },
  captionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 14,
    gap: 12,
  },
  thumbnail: { width: 60, height: 60, borderRadius: 4, backgroundColor: '#efefef' },
  captionInput: {
    flex: 1,
    fontSize: 15,
    color: '#000',
    minHeight: 60,
    textAlignVertical: 'top',
  },
  divider: { height: 0.5, backgroundColor: '#dbdbdb' },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  menuLabel: { fontSize: 15, color: '#000' },
  menuRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  menuValue: { fontSize: 14, color: '#8e8e8e' },
  preview: { width, height: width, marginTop: 10, backgroundColor: '#efefef' },
});

export default EditPhotoScreen;
