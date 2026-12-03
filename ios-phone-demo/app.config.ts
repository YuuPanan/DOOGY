import { ConfigContext, ExpoConfig } from 'expo/config';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

function demoArtwork() {
  const images: Record<string, string> = {};
  for (const folder of ['common', 'illustrations', 'demo']) {
    const directory = join(__dirname, 'assets', 'pawch', folder);
    for (const file of readdirSync(directory).filter(name => name.endsWith('.svg'))) {
      images[basename(file, '.svg')] = 'data:image/svg+xml;base64,' + readFileSync(join(directory, file)).toString('base64');
    }
  }
  return images;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const variant = process.env.APP_VARIANT ?? 'production', preview = ['development', 'preview'].includes(variant);
  const iosLocalValidation = preview && process.env.DOOGY_IOS_LOCAL_VALIDATION === '1';
  for (const name of ['EXPO_PUBLIC_CN_API_URL', 'EXPO_PUBLIC_GLOBAL_API_URL', 'EXPO_PUBLIC_API_URL']) {
    const raw = process.env[name]; if (!raw) continue;
    const url = new URL(raw);
    if ((!preview && url.protocol !== 'https:') || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) throw new Error(`${name} 必须为无附加路径的服务器根地址，正式包仅允许 HTTPS`);
  }
  if (!preview && process.env.EXPO_PUBLIC_ALLOW_LOCAL_HTTP === '1') throw new Error('正式包不能启用本地 HTTP');
  return {
    ...config, name: iosLocalValidation ? 'DOOGY Preview' : preview ? 'DOOGY 内测' : 'DOOGY', slug: 'doogy-mobile', version: '0.1.7', orientation: 'portrait', userInterfaceStyle: 'light',
    ios: { ...config.ios, supportsTablet: false, bundleIdentifier: iosLocalValidation ? 'com.doogy.mobile.localvalidation' : preview ? 'com.doogy.mobile.preview' : 'com.doogy.mobile',
      ...(iosLocalValidation ? { buildNumber: '2' } : {}),
      infoPlist: { CFBundleDisplayName: preview ? 'DOOGY Preview' : 'DOOGY', CFBundleDevelopmentRegion: 'en', CFBundleLocalizations: ['en'],
        NSAppTransportSecurity: preview ? { NSAllowsLocalNetworking: true } : {} } },
    android: { ...config.android, versionCode: 8, package: preview ? 'com.doogy.mobile.preview' : 'com.doogy.mobile',
      blockedPermissions: ['android.permission.CAMERA', 'android.permission.ACCESS_FINE_LOCATION', 'android.permission.ACCESS_COARSE_LOCATION', 'android.permission.ACCESS_BACKGROUND_LOCATION'] },
    plugins: [ ['expo-dev-client', { addGeneratedScheme: preview }], 'expo-secure-store', 'expo-sharing', ['expo-image-picker', { photosPermission: 'Choose a photo for your pet’s profile.', cameraPermission: false, microphonePermission: 'Record your pet’s sounds when you start a recording.' }],
      ['expo-audio', { microphonePermission: 'Record your pet’s sounds. Recording stops when you leave the screen or the app.', recordAudioAndroid: true, enableBackgroundRecording: false, enableBackgroundPlayback: false }],
      ['expo-video', { supportsBackgroundPlayback: false, supportsPictureInPicture: false }], ['./plugins/withLocalNetwork.cjs', { enabled: preview }] ],
    extra: { variant, hardware: 'not_configured', iosLocalValidation, ...(iosLocalValidation && { demoArtwork: demoArtwork() }) },
  };
};
