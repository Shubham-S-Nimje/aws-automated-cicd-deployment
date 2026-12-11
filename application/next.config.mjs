/** @type {import('next').NextConfig} */
const nextConfig = {
  // "standalone" creates a minimal server bundle, which keeps the Docker image small.
  output: "standalone",
  poweredByHeader: false,
};

export default nextConfig;
