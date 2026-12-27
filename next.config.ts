import type { NextConfig } from "next";
import legacy from "./content/legacy.json";
import { sections } from "./app/ui/sections";

const config: NextConfig = {
  output: "standalone",
  outputFileTracingIncludes: { "/*": ["./content/homepage/*.webp"] },
  agentRules: false,
  devIndicators: false,
  allowedDevOrigins: ["127.0.0.1", "edge"],
  serverExternalPackages: ["playwright-core", "pg", "ioredis"],
  poweredByHeader: false,
  async redirects() {
    const routes:Record<string,string> = {
      ...legacy,
      "become-a-member":"/membership",
      "incentive-certificate":"/services/cash-incentive",
      "export_data/1003":"/association/export-data",
      "contact-us":"/association/contact-us",
      "news-events/page/:page":"/news-events",
    };
    for (const section of sections) {
      for (const [slug] of section.pages) {
        if (!["membership","verify","#services"].includes(slug)) routes[slug] = "/association/"+slug;
      }
    }
    return Object.entries(routes).map(([source,destination])=>({
      source:"/"+encodeURI(source), destination, permanent:true
    }));
  },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ] }];
  },
};

export default config;
