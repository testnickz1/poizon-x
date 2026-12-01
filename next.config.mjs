/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: { serverActions: { bodySizeLimit: '4mb' } },
  // Оптимизатор картинок (/_next/image) не используется: next/image в проекте нет. Отключаем, чтобы не держать лишнюю поверхность атаки.
  images: { unoptimized: true },
};
export default nextConfig;
