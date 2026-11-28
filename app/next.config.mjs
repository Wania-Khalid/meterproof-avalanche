/** @type {import('next').NextConfig} */
const nextConfig = {
  // Hackathon setting: don't let a small type error block the demo build.
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
