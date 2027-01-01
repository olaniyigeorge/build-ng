import { defineConfig } from "vite";
import { accessStore } from "./server/access.mjs";
import { gate } from "./server/site.mjs";

function protect(server, root) {
  const store = accessStore();
  server.httpServer?.once("close", () => store.close());
  server.middlewares.use(gate(store, root));
}

export default defineConfig({
  plugins: [
    {
      name: "city-access",
      configureServer(server) {
        protect(server, "public");
      },
      configurePreviewServer(server) {
        protect(server, "dist");
      },
    },
  ],
  server: {
    fs: {
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/*.sqlite*"],
    },
  },
  optimizeDeps: {
    include: ["leaflet", "osmtogeojson", "polygon-clipping", "fast-png"],
  },
});
