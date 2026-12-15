import { defineConfig, devices } from '@playwright/test';

const gl = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

export default defineConfig({
  testDir: 'test/e2e',
  timeout: 60_000,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173' },
  webServer: { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: true },
  projects: [
    { name: 'pc', use: { viewport: { width: 1440, height: 900 }, launchOptions: { args: gl } } },
    { name: 'tablet', use: { ...devices['iPad Mini'], browserName: 'chromium', launchOptions: { args: gl } } },
    { name: 'phone', use: { ...devices['Pixel 7'], launchOptions: { args: gl } } },
    // Safari engine: only where WebKit is installed (GitHub CI sets WEBKIT=1)
    ...(process.env.WEBKIT ? [
      { name: 'iphone', use: { ...devices['iPhone 15'] } },
      { name: 'ipad', use: { ...devices['iPad Pro 11'] } },
    ] : []),
  ],
});
