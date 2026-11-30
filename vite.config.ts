import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  Object.assign(process.env, env);

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'vercel-api-dev-middleware',
        configureServer(server) {
          server.middlewares.use(async (req, res, next) => {
            const url = req.url || '';
            const match = url.match(/^\/api\/([a-zA-Z0-9_-]+)(?:\?.*)?$/);
            if (!match) {
              return next();
            }

            const endpointName = match[1];

            // 1. Read and JSON-parse the body
            let bodyData = '';
            req.on('data', chunk => {
              bodyData += chunk.toString();
            });

            req.on('end', async () => {
              if (bodyData) {
                try {
                  (req as any).body = JSON.parse(bodyData);
                } catch {
                  (req as any).body = bodyData;
                }
              } else {
                (req as any).body = {};
              }

              // 2. Build shim of Vercel res
              const vercelRes: any = res;
              vercelRes.status = function (code: number) {
                res.statusCode = code;
                return vercelRes;
              };
              vercelRes.json = function (obj: any) {
                if (!res.headersSent) {
                  res.setHeader('Content-Type', 'application/json');
                }
                res.end(JSON.stringify(obj));
                return vercelRes;
              };
              vercelRes.setHeader = function (name: string, value: any) {
                res.setHeader(name, value);
                return vercelRes;
              };

              // 3. await import the matching ./api/<name>.js and call default export
              try {
                const modulePath = `./api/${endpointName}.js`;
                const mod = await import(modulePath);
                const handler = mod.default;
                if (typeof handler === 'function') {
                  await handler(req, vercelRes);
                } else {
                  vercelRes.status(500).json({ error: `Handler for ${endpointName} is not a function` });
                }
              } catch (err: any) {
                console.error(`Error executing /api/${endpointName}:`, err);
                if (!res.headersSent) {
                  vercelRes.status(err.status || 500).json({ error: err.message || 'Internal Server Error' });
                }
              }
            });
          });
        }
      }
    ],
    server: {
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
        'Cross-Origin-Embedder-Policy': 'unsafe-none',
      }
    }
  }
})
