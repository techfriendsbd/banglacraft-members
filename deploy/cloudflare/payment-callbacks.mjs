const callbackPaths = new Set([
  "/api/payments/success",
  "/api/payments/failure",
  "/api/payments/cancel",
  "/api/payments/ipn",
  "/api/payments/sandbox-success",
  "/api/payments/sandbox-failure",
  "/api/payments/sandbox-cancel",
  "/api/payments/sandbox-ipn",
]);
const maximumCallbackSize = 64_000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!callbackPaths.has(url.pathname)) {
      // The production route is attached only to banglacraft.org/api/payments/*.
      return url.hostname === "banglacraft.org" ? fetch(request) : new Response(null, { status: 404 });
    }
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
    if (!request.body) return new Response(null, { status: 400 });
    if (Number(request.headers.get("content-length")) > maximumCallbackSize) return new Response(null, { status: 413 });

    try {
      const reader = request.body.getReader();
      const bytes = new Uint8Array(maximumCallbackSize);
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (size + value.byteLength > maximumCallbackSize) {
          await reader.cancel();
          return new Response(null, { status: 413 });
        }
        bytes.set(value, size);
        size += value.byteLength;
      }
      if (!size) return new Response(null, { status: 400 });

      // A fixed-size body lets Workers set Content-Length for the portal's form handler.
      const headers = new Headers();
      const contentType = request.headers.get("content-type");
      if (contentType) headers.set("content-type", contentType);
      const target = new URL(url.pathname + url.search, env.PORTAL_ORIGIN);
      return await fetch(target, { method: "POST", headers, body: bytes.subarray(0, size), redirect: "manual" });
    } catch {
      return new Response("Payment endpoint temporarily unavailable.", { status: 502 });
    }
  },
};
