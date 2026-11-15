export const metadata = { title: "로그인 · 나의 AI 워크스페이스" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="card" style={{ maxWidth: 420, margin: "60px auto", display: "grid", gap: 14 }}>
      <h1 style={{ margin: 0, fontSize: 22 }}>로그인</h1>
      <p className="muted" style={{ margin: 0 }}>허용된 Google 계정으로만 들어올 수 있습니다.</p>
      {error && <div className="notice notice-warn">{error}</div>}
      <a className="btn btn-primary" href="/api/auth/google?purpose=login" style={{ textAlign: "center" }}>
        Google로 로그인
      </a>
    </div>
  );
}
