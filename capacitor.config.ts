import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Уникальный id приложения. Если будете публиковать в Google Play — оставьте этот id навсегда.
  appId: 'com.onevs1.countries',
  // Название на рабочем столе телефона
  appName: '1VS1 Страны',
  webDir: 'dist',
  server: {
    // Разрешаем apk-клиенту ходить в интернет (нужно для онлайн-комнат PeerJS/WebRTC)
    androidScheme: 'https',
    cleartext: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 800,
      backgroundColor: '#0a1420',
    },
  },
};

export default config;
