import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import laravel from 'laravel-vite-plugin';
import { defineConfig } from 'vite';

const js = (path) => fileURLToPath(new URL(`./resources/js/${path}`, import.meta.url));

export default defineConfig({
    plugins: [
        laravel({
            input: 'resources/js/app.tsx',
            ssr: 'resources/js/prerender.tsx',
            refresh: true,
        }),
        react(),
        tailwindcss(),
    ],
    resolve: {
        alias: {
            '@': js(''),
            // The screens still import next/link, next/image and next/navigation.
            next: js('next'),
        },
    },
    server: {
        // Vite may otherwise announce [::1], which a Content-Security-Policy cannot name.
        host: '127.0.0.1',
        watch: { ignored: ['**/storage/framework/views/**'] },
    },
});
