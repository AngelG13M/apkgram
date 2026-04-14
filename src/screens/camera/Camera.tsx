/**
 * Pantalla de Cámara
 */

import React, { useState, useRef } from 'react';
import { View, TouchableOpacity, Alert, Text, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { LoadingSpinner } from '../../components/UI';
import * as FileSystem from 'expo-file-system/legacy';

const CameraScreen = ({ navigation }: any) => {
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraType, setCameraType] = useState<'front' | 'back'>('back');
  const [isCameraReady, setIsCameraReady] = useState(false);
  const cameraRef = useRef<any>(null);

  React.useEffect(() => {
    if (permission?.status !== 'granted') {
      requestPermission();
    }
  }, [permission?.status, requestPermission]);

  const handleRequestPermission = async () => {
    const result = await requestPermission();
    if (!result.granted) {
      Alert.alert(
        'Permiso de camara requerido',
        'Activa el permiso de camara para tomar fotos desde la aplicacion.'
      );
    }
  };

  const takePicture = async () => {
    if (!cameraRef.current || !isCameraReady) return;

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.9,
        skipProcessing: true,
      });

      if (!photo?.uri) {
        Alert.alert('No se pudo tomar la foto', 'Intenta nuevamente.');
        return;
      }

      const file = await FileSystem.getInfoAsync(photo.uri);
      if (!file.exists) {
        Alert.alert('Foto invalida', 'La imagen no pudo guardarse correctamente.');
        return;
      }

      navigation.navigate('EditPhoto', { imageUri: photo.uri });
    } catch (error) {
      console.error('Error taking picture:', error);
      Alert.alert('Error de camara', 'No se pudo capturar la imagen.');
    }
  };

  if (!permission) {
    return <LoadingSpinner />;
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.permissionContainer} edges={['top']}>
        <View style={styles.permissionBody}>
          <Ionicons name="camera-outline" size={56} color="#8e8e8e" />
          <Text style={styles.permissionTitle}>Permiso de camara</Text>
          <Text style={styles.permissionMessage}>
            Necesitas habilitar la camara para tomar una foto.
          </Text>

          <TouchableOpacity style={styles.permissionPrimaryBtn} onPress={handleRequestPermission}>
            <Text style={styles.permissionPrimaryBtnText}>Conceder permiso</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.permissionSecondaryBtn}
            onPress={() => navigation.goBack()}>
            <Text style={styles.permissionSecondaryBtnText}>Volver</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView
        ref={cameraRef}
        facing={cameraType}
        onCameraReady={() => setIsCameraReady(true)}
        style={{ flex: 1 }}
      />
      {/* Overlay de controles usando posición absoluta */}
      <SafeAreaView
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        pointerEvents="box-none">
        {/* Header */}
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            paddingTop: 16,
          }}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 8 }}>
            <Ionicons name="close" size={28} color="white" />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setCameraType(cameraType === 'back' ? 'front' : 'back')}
            style={{ padding: 8 }}>
            <Ionicons name="camera-reverse" size={28} color="white" />
          </TouchableOpacity>
        </View>

        {/* Bottom Controls */}
        <View
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            paddingBottom: 40,
            gap: 32,
          }}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 8 }}>
            <Ionicons name="image-outline" size={28} color="white" />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={takePicture}
            disabled={!isCameraReady}
            style={{
              height: 72,
              width: 72,
              borderRadius: 36,
              borderWidth: 4,
              borderColor: 'white',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <View style={{ height: 60, width: 60, borderRadius: 30, backgroundColor: 'white' }} />
          </TouchableOpacity>

          <TouchableOpacity style={{ padding: 8 }}>
            <Ionicons name="flash-outline" size={28} color="white" />
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </View>
  );
};

export default CameraScreen;

const styles = StyleSheet.create({
  permissionContainer: {
    flex: 1,
    backgroundColor: '#fff',
  },
  permissionBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  permissionTitle: {
    marginTop: 16,
    fontSize: 20,
    fontWeight: '700',
    color: '#000',
  },
  permissionMessage: {
    marginTop: 8,
    fontSize: 14,
    color: '#8e8e8e',
    textAlign: 'center',
  },
  permissionPrimaryBtn: {
    marginTop: 24,
    width: '100%',
    borderRadius: 8,
    backgroundColor: '#3797EF',
    paddingVertical: 12,
    alignItems: 'center',
  },
  permissionPrimaryBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  permissionSecondaryBtn: {
    marginTop: 12,
    width: '100%',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dbdbdb',
    paddingVertical: 12,
    alignItems: 'center',
  },
  permissionSecondaryBtnText: {
    color: '#000',
    fontSize: 15,
    fontWeight: '600',
  },
});
