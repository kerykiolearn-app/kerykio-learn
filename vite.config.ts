import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { defineConfig } from 'vite'
import { kerykioApiPlugin } from './viteKerykioPlugin.ts'

// Kerykio Learn Central API Gateway (OpenAI & Gemini Live)
export default defineConfig(({ command, mode, isPreview }) => {
  const isProductionOrRender =
    command === 'build' ||
    Boolean(isPreview) ||
    mode === 'production' ||
    process.env.NODE_ENV === 'production' ||
    process.env.RENDER === 'true' ||
    process.env.KERYKIO_DISABLE_BASIC_SSL === 'true';

  return {
    plugins: [
      tailwindcss(),
      react(),
      ...(isProductionOrRender ? [] : [basicSsl()]),
      kerykioApiPlugin()
    ],
    server: {
      host: true,
      port: process.env.PORT ? parseInt(process.env.PORT) : 5173,
      open: false,
      allowedHosts: true,
      warmup: {
        clientFiles: [
          './src/main.tsx',
          './src/App.tsx',
          './src/components/chat/ChatView.tsx',
          './src/index.css'
        ]
      },
      watch: {
        ignored: ['**/backend_data/**', '**/tests/**', '**/*.tmp']
      }
    },
    preview: {
      host: true,
      port: process.env.PORT ? parseInt(process.env.PORT) : 5173,
      allowedHosts: true
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (id.includes('/three/') || id.includes('\\three\\')) return 'vendor-three';
            if (id.includes('/katex/') || id.includes('\\katex\\')) return 'vendor-katex';
            if (id.includes('/framer-motion/') || id.includes('\\framer-motion\\')) return 'vendor-motion';
            if (id.includes('/@elevenlabs/') || id.includes('\\@elevenlabs\\')) return 'vendor-elevenlabs';
            if (id.includes('/lucide-react/') || id.includes('\\lucide-react\\')) return 'vendor-icons';
            if (id.includes('/react-dom/') || id.includes('\\react-dom\\') || id.includes('/react/') || id.includes('\\react\\')) {
              return 'vendor-react';
            }
          }
        }
      }
    }
  };
})
