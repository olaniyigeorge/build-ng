import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import sirv from "sirv";
import { accessStore, sessionSeconds } from "./access.mjs";
import { validateEngineConfig } from "../packages/city-engine/script-config.ts";

// Run before Vite locally, or before serving any built assets in production.
export function gate(
  store,
  root,
  origin = process.env.BUILDNG_ORIGIN,
  liveConfigPath = process.env.BUILDNG_LIVE_CONFIG ||
    "build/live-engine-config.json",
) {
  const files = sirv(root, { single: false, extensions: [] });
  const secure = origin?.startsWith("https://") || false;
  const cookie = (token, seconds) =>
    "buildng_session=" +
    token +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
    seconds +
    (secure ? "; Secure" : "");
  const readLiveConfig = () => {
    if (!existsSync(liveConfigPath))
      return { revision: 0, updatedAt: null, config: null };
    try {
      return JSON.parse(readFileSync(liveConfigPath, "utf8"));
    } catch {
      return { revision: 0, updatedAt: null, config: null };
    }
  };
  return async (req, res, next) => {
    const end = (code, text = "") => {
      res.statusCode = code;
      res.end(text);
    };
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Vary", "Cookie");
    try {
      const path = req.url.split("?")[0];
      const token = req.headers.cookie?.match(
        /(?:^|;\s*)buildng_session=([a-zA-Z0-9_-]{43})(?:;|$)/,
      )?.[1];
      if (path === "/access/login" || path === "/access/logout") {
        if (req.method !== "POST") return end(405);
        if (req.headers.origin !== (origin || "http://" + req.headers.host))
          return end(403);
        if (path === "/access/logout") {
          store.logout(token);
          res.setHeader("Set-Cookie", cookie("", 0));
          return end(204);
        }
        if (req.headers["content-type"] !== "application/x-www-form-urlencoded")
          return end(415);
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 512) return end(413);
        }
        const session = store.login(
          new URLSearchParams(body).get("key")?.trim() || "",
        );
        if (!session) return end(401);
        store.logout(token);
        res.setHeader("Set-Cookie", cookie(session, sessionSeconds));
        return end(204);
      }
      if (path === "/api/engine/config") {
        const member = store.lookup(token);
        if (!member) return end(403, "Interactive access required");
        if (req.method === "GET") {
          res.setHeader("Content-Type", "application/json");
          return end(200, JSON.stringify(readLiveConfig()));
        }
        if (req.method === "POST") {
          if (req.headers.origin !== (origin || "http://" + req.headers.host))
            return end(403);
          let body = "";
          for await (const chunk of req) {
            body += chunk;
            if (body.length > 65536) return end(413);
          }
          let config;
          try {
            const parsed = JSON.parse(body);
            config = validateEngineConfig(parsed.config ?? parsed);
          } catch (err) {
            return end(
              400,
              err instanceof Error ? err.message : "Invalid engine config",
            );
          }
          const payload = {
            revision: Date.now(),
            updatedAt: new Date().toISOString(),
            config,
          };
          mkdirSync(dirname(liveConfigPath), { recursive: true });
          writeFileSync(
            liveConfigPath,
            JSON.stringify(payload, null, 2) + "\n",
          );
          res.setHeader("Content-Type", "application/json");
          return end(200, JSON.stringify(payload));
        }
        return end(405);
      }
      if (req.method !== "GET" && req.method !== "HEAD") return end(405);
      if (/^\/films\/[a-z]+\.(mp4|jpg)$/.test(path)) {
        res.setHeader("Cache-Control", "public, max-age=3600");
        return files(req, res, () => end(404));
      }
      const member = store.lookup(token);
      if (path === "/access/session") {
        res.setHeader("Content-Type", "application/json");
        return end(200, JSON.stringify(member ?? { role: "free" }));
      }
      if (!member && (path === "/" || path === "/index.html")) {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        return end(200, readFileSync(join(root, "watch.html")));
      }
      if (!member) return end(403, "Interactive access required");
      return next();
    } catch {
      if (!res.headersSent) end(500, "Unable to load this view");
      else res.destroy();
    }
  };
}

export function site(store, root = "dist", origin) {
  const authorize = gate(store, root, origin);
  const assets = sirv(root, { single: false });
  return createServer((req, res) =>
    authorize(req, res, () => assets(req, res)),
  );
}

if (import.meta.main) {
  const port = Number(process.env.PORT || 5182);
  site(accessStore()).listen(port, "127.0.0.1", () =>
    console.log("BuildNG running on http://127.0.0.1:" + port),
  );
}
