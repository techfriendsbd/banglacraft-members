import { createServer } from "node:http";
import Redis from "ioredis";
import { WebSocket, WebSocketServer } from "ws";
import { membershipHandoffChannel } from "../lib/membership-events.mjs";

const origin = new URL(process.env.APP_ORIGIN).origin;
const portal = new URL(process.env.PORTAL_INTERNAL_ORIGIN);
const requests = new Map();
const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
const subscriber = new Redis(process.env.REDIS_URL, {
  enableOfflineQueue: false, autoResubscribe: false, connectTimeout: 1000,
});
let subscribed = false;

function disconnectSubscribers() {
  subscribed = false;
  for (const socket of sockets.clients) socket.close(1013, "Try again later");
}

subscriber.on("error", () => {});
subscriber.on("close", disconnectSubscribers);
subscriber.on("ready", async () => {
  try {
    await subscriber.subscribe(membershipHandoffChannel);
    subscribed = subscriber.status === "ready";
  } catch {
    disconnectSubscribers();
    subscriber.disconnect(true);
  }
});

async function access(id, view, cookie) {
  const url = new URL(`/api/realtime/membership-access/${id}`, portal);
  url.searchParams.set("view", view);
  try {
    const response = await fetch(url, { headers: { cookie }, redirect: "error", signal: AbortSignal.timeout(2500) });
    return response.status === 204 ? 204 : response.status === 404 ? 404 : 503;
  } catch {
    return 503;
  }
}

subscriber.on("message", (channel, id) => {
  if (channel !== membershipHandoffChannel || !subscribed) return;
  for (const peer of requests.get(id) ?? []) {
    void access(id, peer.view, peer.cookie).then(status => {
      if (peer.socket.readyState !== WebSocket.OPEN) return;
      if (status === 204) peer.socket.send("membership-updated");
      else peer.socket.close(status === 404 ? 1008 : 1013);
    });
  }
});

const server = createServer({ headersTimeout: 5000 }, (request, response) => {
  if (request.url !== "/healthz") return response.writeHead(404).end();
  response.writeHead(subscribed ? 200 : 503).end();
});

server.on("upgrade", async (request, socket, head) => {
  socket.on("error", () => socket.destroy());
  const reject = (status, message) => socket.end(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  if (request.headers.origin !== origin) return reject(403, "Forbidden");
  if (!URL.canParse(request.url, origin)) return reject(404, "Not Found");
  const url = new URL(request.url, origin);
  const id = url.pathname.match(/^\/ws\/membership-status\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/)?.[1];
  const view = url.searchParams.get("view");
  const cookie = request.headers.cookie;
  if (!id || !cookie || (view !== "guest" && view !== "account")) return reject(404, "Not Found");
  if (!subscribed) return reject(503, "Service Unavailable");
  socket.pause();
  const status = await access(id, view, cookie);
  if (socket.destroyed) return;
  if (status === 404) return reject(404, "Not Found");
  if (status !== 204 || !subscribed) return reject(503, "Service Unavailable");

  sockets.handleUpgrade(request, socket, head, connection => {
    const peer = { socket: connection, view, cookie, alive: true };
    const listeners = requests.get(id) ?? new Set();
    listeners.add(peer);
    requests.set(id, listeners);
    connection.on("error", () => connection.terminate());
    connection.on("pong", () => { peer.alive = true; });
    connection.on("message", () => connection.close(1008));
    connection.once("close", () => {
      listeners.delete(peer);
      if (!listeners.size) requests.delete(id);
    });
    connection.send("ready");
  });
  socket.resume();
});

setInterval(() => {
  for (const listeners of requests.values()) {
    for (const peer of listeners) {
      if (peer.socket.readyState !== WebSocket.OPEN) continue;
      if (!peer.alive) peer.socket.terminate();
      else {
        peer.alive = false;
        peer.socket.ping();
      }
    }
  }
}, 25000).unref();

server.listen(3001, "0.0.0.0");
