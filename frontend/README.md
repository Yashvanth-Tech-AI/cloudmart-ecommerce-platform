# CloudMart Frontend (Next.js App Router + TypeScript + Tailwind CSS)

Tier 1 Presentation / Web Tier deployed behind Nginx on Private Web EC2 instances fronted by the Public Application Load Balancer.

## Security Architecture (BFF Pattern)
- All browser API requests go through Next.js server-side Route Handlers (`/api/auth/*` and `/api/bff/*`).
- Access & Refresh JWTs are stored exclusively in `HttpOnly`, `Secure`, `SameSite=Lax` cookies (never `localStorage`).
- Expired access tokens are transparently refreshed server-side on `401 Unauthorized`.
- `INTERNAL_API_BASE_URL` is a server-only environment variable and is never bundled into browser JS.

## Commands
```bash
npm ci
npm run build
npm run start
```
