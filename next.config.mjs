const backend = (
  process.env.OCEAN_API_URL || "https://ocean.rowolfs.ru/api/v1"
).replace(/\/+$/, "")

/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return [{ source: "/ocean-api/:path*", destination: `${backend}/:path*` }]
  }
}

export default nextConfig
