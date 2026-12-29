/** @type {import('next').NextConfig} */
const backendUrl = (process.env.BACKEND_ORIGIN || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000')
  .trim().replace(/(?:\/api\/v1)?\/?$/, '');
if (process.env.VERCEL_ENV === 'production' && !backendUrl.startsWith('https://')) {
  throw new Error('Set BACKEND_ORIGIN to the HTTPS API origin before deploying.');
}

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
