import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  env: {
    NEXT_API_URL: process.env.NEXT_API_URL || 'http://localhost:5000',
    NEXT_WS_URL: process.env.NEXT_WS_URL || 'ws://localhost:5000',
  },
};

export default nextConfig;
