import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // собираем standalone для компактного docker-образа
  output: 'standalone',
  // oracledb нельзя тащить в бандл next, оставляем внешним пакетом на сервере
  serverExternalPackages: ['oracledb'],
};

export default nextConfig;
