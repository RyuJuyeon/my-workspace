import OrdersClient from "./OrdersClient";

export const metadata = { title: "업무 지시 · 나의 AI 워크스페이스" };

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <OrdersClient initialId={id ?? null} />;
}
