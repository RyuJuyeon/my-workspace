import type { Metadata, Viewport } from "next";
import CommandBar from "./CommandBar";
import Rail from "./Rail";
import "./globals.css";
import styles from "./layout.module.css";

export const metadata: Metadata = {
  title: "나의 AI 워크스페이스",
  description: "교사 1인용 개인 AI 워크스페이스",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#23352e" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <head>
        {/* 글꼴: Pretendard(인터넷이 없으면 맑은 고딕으로) */}
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      </head>
      <body>
        <div className={styles.shell}>
          <Rail />
          <div className={styles.content}>
            <header className={styles.top}>
              <CommandBar />
            </header>
            <main className={styles.main}>{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}
