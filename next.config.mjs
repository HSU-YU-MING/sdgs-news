/** @type {import('next').NextConfig} */
const nextConfig = {
  // 輸出純靜態網站(前端為主架構),產生 out/ 資料夾給 Cloudflare Pages 用。
  output: 'export',
  reactStrictMode: true,
  images: { unoptimized: true },
  // onnxruntime-web 的 .mjs 用 new URL('ort-wasm-*.wasm', import.meta.url) 指向引擎檔,
  // webpack 看到就會把它複製進 _next/static/media——asyncify 版 28.7 MB,超過 Cloudflare Pages
  // 單檔 25 MiB 上限,整個部署直接失敗(2026-12-29 升 transformers 4.4.0 時踩到)。
  // 這份複製品根本不會被用到:transformers 在瀏覽器會把 wasmPaths 設成 jsDelivr CDN
  // (見 transformers.web.js 的 ONNX_ENV.wasm.wasmPaths)。所以只對 onnxruntime-web
  // 關掉 URL 資源解析,不要把 wasm 搬進自己的產物。
  webpack: (config) => {
    config.module.rules.push({
      test: /[\\/]node_modules[\\/]onnxruntime-web[\\/]/,
      parser: { url: false },
    });
    return config;
  },
};

export default nextConfig;
