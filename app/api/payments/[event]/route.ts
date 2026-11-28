import { after } from "next/server";
import { issue } from "../../../../lib/certificates";
import { appOrigin, InputError } from "../../../../lib/db";
import { gatewayNotification } from "../../../../lib/payments";

export async function POST(request: Request, context: { params: Promise<{ event: string }> }) {
  const { event } = await context.params;
  const length = Number(request.headers.get("content-length"));
  if (!["success","failure","cancel","ipn"].includes(event) || !length || length > 64000) return new Response(null,{ status:400 });
  try {
    const result = await gatewayNotification(event,await request.formData());
    if (result.issuing && result.id) after(() => issue(result.id).catch(console.error));
    if (event === "ipn") return new Response("OK");
    return Response.redirect(new URL("/portal/payment/"+(result.id || "status"),appOrigin()),303);
  } catch (error) {
    console.error("Payment callback failed",error instanceof InputError ? error.message : "Gateway response unavailable");
    return new Response("Payment validation temporarily unavailable.", { status:502 });
  }
}
