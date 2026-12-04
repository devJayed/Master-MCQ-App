const apiOrigin = (
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.NODE_ENV === 'production'
    ? 'https://master-mcq-app-api.vercel.app/api'
    : 'http://localhost:5000/api')
).replace(/\/+$/, '');

const apiProxyPath = '/backend-api/:path*';

export default {
  async rewrites() {
    return [{ source: apiProxyPath, destination: `${apiOrigin}/:path*` }];
  },
  async headers() {
    return [
      {
        source: apiProxyPath,
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
          { key: 'x-vercel-enable-rewrite-caching', value: '0' },
        ],
      },
    ];
  },
};
