import type { NextConfig } from 'next';

// The browser calls /backend/... on the portal's own address and the host passes it on to the API. That way the portal
// works on any address (Vercel, previews, a custom domain) without adding each one to the API's ADMIN_ORIGIN.
const apiUrl = (process.env.EZE_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

const config: NextConfig = {
  transpilePackages: ['@eze/client', '@eze/shared'],
  rewrites: async () => [{ source: '/backend/:path*', destination: `${apiUrl}/:path*` }],
};
export default config;
