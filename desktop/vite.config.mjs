// Vite dev server for the renderer, used for design work in a plain browser.
// Electron still loads renderer/index.html directly; this config is dev-only.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));

const mockBridge = {
  name: 'adam-mock-bridge',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url === '/' || req.url === '/index.html') { res.writeHead(302, { Location: '/renderer/index.html' }); res.end(); return; }
      next();
    });
  },
  transformIndexHtml(html) {
    return html.replace("script-src 'self';", "script-src 'self'; worker-src 'self' blob:;").replace(
      /<script type="module" src="\.\/main\.mjs[^"]*"><\/script>/,
      match => '<script type="module" src="/dev/mock-adam.mjs"></script>\n  ' + match,
    );
  },
};

export default defineConfig({
  root: here,
  appType: 'mpa',
  plugins: [mockBridge],
  server: { port: 5173, strictPort: true, open: false },
});
