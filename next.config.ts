import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 로컬 JSON 저장 파일과 prompts 폴더를 서버에서 읽습니다.
  outputFileTracingIncludes: { "/**": ["./prompts/**/*", "./config/**/*"] },
};

export default nextConfig;
