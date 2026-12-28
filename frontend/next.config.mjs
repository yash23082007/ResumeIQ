/** @type {import('next').NextConfig} */
const backendUrl = process.env.NEXT_PUBLIC_API_URL || process.env.BACKEND_ORIGIN || 'http://127.0.0.1:8000';

const nextConfig = {
  devIndicators: false,
  async headers() {
    return [{source:'/share/:token',headers:[
      {key:'Referrer-Policy',value:'no-referrer'}, {key:'X-Robots-Tag',value:'noindex, nofollow'},
      {key:'Cache-Control',value:'private, no-store'}, {key:'X-Frame-Options', value:'DENY'}
    ]}];
  },
  poweredByHeader: false,
  // Proxy API requests to backend
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${backendUrl}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
