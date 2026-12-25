import { NextResponse, type NextRequest } from "next/server";

// Next.js config redirects carry the original query string to the destination.
// Use a fixed URL here so WooCommerce order keys stay on the original host.
export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (/^\/(?:association\/)?(?:policies|privacy-policy|terms-conditions|return-refund-policy)\/?$/i.test(path)) {
    return new Response("This policy is no longer available.", {
      status: 410,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const readOnly = request.method === "GET" || request.method === "HEAD";
  return NextResponse.redirect("https://rish.bd/", {
    status: readOnly ? 301 : 303,
    headers: { "Referrer-Policy": "no-referrer" },
  });
}

export const config = {
  matcher: [
    "/shop/:path*", "/product/:path*", "/product-category/:path*", "/product-tag/:path*",
    "/cart/:path*", "/checkout/:path*", "/my-account/:path*",
    "/policies", "/privacy-policy", "/terms-conditions", "/return-refund-policy",
    "/association/policies", "/association/privacy-policy",
    "/association/terms-conditions", "/association/return-refund-policy",
  ],
};
