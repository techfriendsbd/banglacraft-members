import { query } from "../../../lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await query("select 1");
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Database readiness check failed",error);
    return Response.json({ status:"unavailable" },{ status:503, headers:{ "Cache-Control":"no-store" } });
  }
}
