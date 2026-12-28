/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return [{ source: "/", destination: "/api/console" }];
  },
  outputFileTracingIncludes: {
    "/api/[...path]": ["./content/**/*", "./lib/**/*", "./js/mqtt.js"],
    "/operator/js/[file]": ["./content/js/**/*"],
  },
};

export default nextConfig;
