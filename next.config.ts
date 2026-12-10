import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,

  // Exclude Prisma binary engines from static Next.js server bundling
  serverExternalPackages: ["@prisma/client"],

  // Whitelist local loopback, LAN subnets, SoloHost/PiNet domains, and tunneling relays
  allowedDevOrigins: [
    "localhost",
    "127.0.0.1",
    "192.168.8.108",
    "192.168.8.110",
    "*.local",
    "solohost.pinet.com",
    "*.solohost.pinet.com",
    "*.pinet.com",
    "*.trycloudflare.com",
    "*.loca.lt",
    "bazaarrepublic3496.pinet.com",
  ],

  // Native container edge proxies for sibling microservice bridges
  async rewrites() {
    return [
      {
        source: "/apps/ai/:path*",
        destination: "http://bzr-openclaw-ai:8000/:path*",
      },
      {
        source: "/apps/jira/:path*",
        destination: "http://bzr-atlassian-mcp:19000/:path*",
      },
    ];
  },

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // 1. Hardware biometric enclave & WebAuthn passkey delegation (Samsung Knox / S23)
          {
            key: "Permissions-Policy",
            value: "publickey-credentials-create=(*), publickey-credentials-get=(*)",
          },
          // 2. Pi Sandbox / PiNet iframe embedding, LAN HTTP origins (RFC1918 192.168.x.x / 10.x.x.x / 172.16-31.x.x / localhost / .local),
          //    and required Pi / Soroban endpoints.
          //    Note: CSP3 rejects IP wildcard syntax like http://192.168.*, so scheme `http:` + explicit localhost/.local
          //    sources are used to permit local store LAN origins without browser CSP parse warnings.
          {
            key: "Content-Security-Policy",
            value: [
              "frame-ancestors 'self' https://*.pinet.com https://*.minepi.com;",
              "connect-src 'self' http: http://localhost:* http://127.0.0.1:* http://*.local:* https://*.local:* https://socialchain.app https://*.minepi.com https://*.pinet.com https://rpc.testnet.minepi.com https://api.testnet.minepi.com https://api.mainnet.minepi.com https://soroban-testnet.stellar.org ws: wss:;",
            ].join(" "),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
