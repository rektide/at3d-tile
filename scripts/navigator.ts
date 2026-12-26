import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { LOOPBACK_HOSTS, NAVIGATOR_EVENTS } from "../src/navigator/input-protocol.ts";
import { watchNavigator } from "./navigator-linux.ts";

export function isLocalRequest({ socket, headers }: IncomingMessage) {
  const { remoteAddress, localPort } = socket;
  const scheme = "encrypted" in socket && socket.encrypted ? "https" : "http";
  const port = localPort === (scheme === "https" ? 443 : 80) ? "" : `:${localPort}`;
  return (
    (remoteAddress === "127.0.0.1" ||
      remoteAddress === "::1" ||
      remoteAddress === "::ffff:127.0.0.1") &&
    LOOPBACK_HOSTS.some((host) => headers.host === host + port) &&
    (headers.origin === undefined || headers.origin === `${scheme}://${headers.host}`) &&
    (headers["sec-fetch-site"] === undefined || headers["sec-fetch-site"] === "same-origin") &&
    headers.forwarded === undefined &&
    headers["x-forwarded-for"] === undefined
  );
}

export function navigatorPlugin(): Plugin {
  return {
    name: "spacenavigator-input",
    apply: "serve",
    configureServer(server) {
      const clients = new Set<ServerResponse>();
      let reader: AbortController | undefined;
      let latest: string | undefined;

      server.middlewares.use((req, res, next) => {
        if (req.url !== NAVIGATOR_EVENTS) return next();
        if (req.method !== "GET" || !isLocalRequest(req)) return res.writeHead(403).end();
        if (process.platform !== "linux") return res.writeHead(204).end();

        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-store, no-transform",
          "Cross-Origin-Resource-Policy": "same-origin",
        });
        res.flushHeaders();
        clients.add(res);
        res.once("close", () => {
          clients.delete(res);
          if (clients.size === 0) {
            reader?.abort();
            reader = undefined;
            latest = undefined;
          }
        });
        if (latest) res.write(latest);
        if (reader) return;

        reader = new AbortController();
        const { signal } = reader;
        void watchNavigator(signal, (frame) => {
          const data = `data: ${JSON.stringify(frame)}\n\n`;
          if (data === latest || signal.aborted) return;
          latest = data;
          for (const client of clients) {
            // Drop a stalled stream rather than queue stale motion for replay.
            if (!client.write(data)) client.destroy();
          }
        }).catch((error) => {
          if (!signal.aborted) {
            server.config.logger.error(`SpaceNavigator: ${error}`);
            for (const client of clients) client.end();
          }
        });
      });
      server.httpServer?.once("close", () => reader?.abort());
    },
  };
}
