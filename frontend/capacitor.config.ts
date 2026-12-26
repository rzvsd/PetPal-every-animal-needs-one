import { existsSync } from 'node:fs';
import type { CapacitorConfig } from '@capacitor/cli';

// Written by `npm run build:production`; any other build is a development one.
const production = existsSync('build/petpal-build.json');

const config: CapacitorConfig = {
  appId: 'com.petpal.app',
  appName: 'PetPal',
  webDir: 'build',
  // Without this, Android stops handing locations to the app about five minutes
  // after the screen goes off. Only Memories needs it, and only development
  // builds have Memories.
  android: production ? {} : { useLegacyBridge: true }
};

export default config;
