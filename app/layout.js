const description = '貼上新聞內容或網址,自動判斷符合哪些聯合國永續發展目標(SDGs)';

// 分享卡(og:image)直接引用作品集的那張:cornhsu.com 的 build 會產生並檢查它存在
// (portfolio/tools/build-og.py 的 SUBSITE_REFS),改作品名會自動同步,這裡不放副本。
export const metadata = {
  metadataBase: new URL('https://sdgs.cornhsu.com'),
  title: 'SDGs 新聞分析器',
  description,
  openGraph: {
    type: 'website',
    url: '/',
    title: 'SDGs 新聞分析器',
    description,
    images: [{
      url: 'https://cornhsu.com/og/sdgs-news.png',
      width: 1200,
      height: 630,
      alt: '分享卡:SDGs 新聞分析器,關鍵字 · 語意向量 · Gemini 三層落 SDG',
    }],
  },
  twitter: { card: 'summary_large_image' },
};

export default function RootLayout({ children }) {
  return (
    <html lang="zh-TW">
      <body>{children}</body>
    </html>
  );
}
