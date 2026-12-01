import fs from 'node:fs';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const SAFARI_UNSAFE_EMAIL_LOOKBEHIND =
  '/(?<=^|\\s|\\p{P}|\\p{S})([-\\.\\w+]+)@([-\\w]+(?:\\.[-\\w]+)+)/gu';
const SAFARI_SAFE_EMAIL_REGEX =
  '/([-\\.\\w+]+)@([-\\w]+(?:\\.[-\\w]+)+)/gu';

function patchSafariRegexLookbehinds(code: string): string {
  if (!code.includes('(?<=^|\\s|\\p{P}|\\p{S})')) return code;
  return code.split(SAFARI_UNSAFE_EMAIL_LOOKBEHIND).join(SAFARI_SAFE_EMAIL_REGEX);
}

function iosSafariRegexCompatPlugin() {
  return {
    name: 'ios-safari-regex-compat',
    enforce: 'pre' as const,
    transform(code: string, id: string) {
      if (id.includes('mdast-util-gfm-autolink-literal') && code.includes('(?<=')) {
        return { code: patchSafariRegexLookbehinds(code), map: null };
      }
      return null;
    },
  };
}

export default defineConfig(({ mode }) => {
    loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        hmr: false,
      },
      plugins: [
        iosSafariRegexCompatPlugin(),
        react(),
        tailwindcss(),
      ],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, './src'),
        },
        dedupe: ['react', 'react-dom'],
      },
      optimizeDeps: {
        include: [
          'react',
          'react-dom',
          'react-dom/client',
          'react/jsx-runtime',
          'react/jsx-dev-runtime',
          '@dnd-kit/core',
          '@dnd-kit/sortable',
          '@dnd-kit/utilities',
          'motion/react',
          'lucide-react',
        ],
        esbuildOptions: {
          plugins: [
            {
              name: 'esbuild-ios-safari-regex-compat',
              setup(build) {
                build.onLoad({ filter: /mdast-util-gfm-autolink-literal[\\/]lib[\\/]index\.js$/ }, async (args) => {
                  const source = await fs.promises.readFile(args.path, 'utf8');
                  return {
                    contents: patchSafariRegexLookbehinds(source),
                    loader: 'js',
                  };
                });
              },
            },
          ],
        },
      },
    };
});
