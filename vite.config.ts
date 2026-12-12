import path from 'path';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
    plugins: [tailwindcss()],
    resolve: {
        alias: {
            '@': path.resolve(__dirname, '.'),
        }
    },
    build: {
        chunkSizeWarningLimit: 800,
        rollupOptions: {
            output: {
                manualChunks: {
                    'maplibre': ['maplibre-gl'],
                    'c2pa': ['@contentauth/c2pa-web'],
                    'react': ['react', 'react-dom'],
                },
            },
        },
    },
    // MapLibre starts its own web worker from a file next to the library; pre-bundling moves the library and leaves the worker behind, so the 3D
    // map would never draw in development. A production build resolves the worker itself.
    optimizeDeps: { exclude: ['maplibre-gl'] },
    server: {
        proxy: {
            '/api': 'http://127.0.0.1:8788',
            // Local check only: lets the harness sign-in page be reached through this dev server (see scripts/dev-harness.mjs).
            '/__login': 'http://127.0.0.1:8788',
        },
    },
});
