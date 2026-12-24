import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Уникальный id приложения. Если будете публиковать в Google Play — оставьте этот id навсегда.
  appId: 'com.onevs1.countries',
  appName: '1VS1 Страны',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
};

export default config;
