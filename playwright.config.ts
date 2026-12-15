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
    { name: 'phone-small', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 660 }, launchOptions: { args: gl } } },
    // Safari and Firefox engines: only where they are installed (GitHub CI sets WEBKIT=1 and FIREFOX=1)
    ...(process.env.WEBKIT ? [
      { name: 'iphone', use: { ...devices['iPhone 12'] } },
      { name: 'ipad', use: { ...devices['iPad Pro 11'] } },
    ] : []),
    ...(process.env.FIREFOX ? [
      { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 }, launchOptions: { firefoxUserPrefs: { 'webgl.force-enabled': true } } } },
    ] : []),
  ],
});
