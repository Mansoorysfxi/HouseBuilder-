import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const SAVED_DESIGN_PATH = path.resolve(process.cwd(), 'saved-design.json');

function houseDesignPersistencePlugin(): Plugin {
  return {
    name: 'house-design-persistence',
    configureServer(server) {
      server.middlewares.use('/api/saved-design', (req, res) => {
        if (req.method === 'GET') {
          if (fs.existsSync(SAVED_DESIGN_PATH)) {
            res.setHeader('Content-Type', 'application/json');
            res.statusCode = 200;
            res.end(fs.readFileSync(SAVED_DESIGN_PATH, 'utf-8'));
          } else {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ exists: false }));
          }
          return;
        }

        if (req.method === 'POST') {
          let body = '';
          req.on('data', (chunk) => {
            body += chunk.toString();
          });
          req.on('end', () => {
            try {
              const parsed = JSON.parse(body);
              fs.writeFileSync(
                SAVED_DESIGN_PATH,
                JSON.stringify(parsed, null, 2),
                'utf-8'
              );
              res.setHeader('Content-Type', 'application/json');
              res.statusCode = 200;
              res.end(JSON.stringify({ ok: true, path: 'saved-design.json' }));
            } catch (err) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: String(err) }));
            }
          });
          return;
        }

        res.statusCode = 405;
        res.end();
      });
    },
  };
}

/** The published site has no server to load the design from, so a copy of it goes out with the build. */
function publishedDesignPlugin(): Plugin {
  return {
    name: 'published-design',
    apply: 'build',
    generateBundle() {
      if (fs.existsSync(SAVED_DESIGN_PATH))
        this.emitFile({ type: 'asset', fileName: 'saved-design.json', source: fs.readFileSync(SAVED_DESIGN_PATH, 'utf-8') });
    },
  };
}

export default defineConfig({
  // Relative, so that the built site works from any folder, such as username.github.io/HouseBuilder/
  base: './',
  plugins: [react(), houseDesignPersistencePlugin(), publishedDesignPlugin()],
  server: {
    host: true,
    port: 5173,
    strictPort: false,
  },
});
