import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'br.pablo.musicaspads',
  appName: 'Músicas e Pads',
  // Mesmo núcleo HTML5 do Android/Linux/Mac (../www), com seed embutida.
  webDir: '../www',
  ios: {
    contentInset: 'always',
  },
};

export default config;
