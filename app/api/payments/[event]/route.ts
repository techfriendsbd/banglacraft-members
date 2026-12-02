import { after } from "next/server";
import { issueRequests } from "../../../../lib/certificates";
import { appOrigin, InputError } from "../../../../lib/db";
import { gatewayNotification, membershipSandboxReturn, sandboxPaymentOutcome } from "../../../../lib/payments";

export async function POST(request: Request, context: { params: Promise<{ event: string }> }) {
  const { event } = await context.params;
  const length = Number(request.headers.get("content-length"));
  const sandboxOutcome = event.startsWith("sandbox-") ? sandboxPaymentOutcome(event.slice("sandbox-".length)) : undefined;
  const sandboxIpn = event === "sandbox-ipn";
  if ((!sandboxOutcome && !sandboxIpn && !["success","failure","cancel","ipn"].includes(event)) || !length || length > 64000) return new Response(null,{ status:400 });
  try {
    const form = await request.formData();
    if (sandboxOutcome || sandboxIpn) {
      const status = form.get("status");
      const path = await membershipSandboxReturn(sandboxOutcome ?? (status === "FAILED" ? "failure" : status === "CANCELLED" ? "cancel" : "success"),form);
      if (!path) return new Response(null,{status:404});
      if (sandboxIpn) return path.endsWith("=unverified") ? new Response(null,{status:400}) : new Response("OK");
      return Response.redirect(new URL(path,appOrigin()),303);
    }
    const result = await gatewayNotification(event,form);
    if (result.issuingIds.length) after(() => issueRequests(result.issuingIds));
    if (event === "ipn") return new Response("OK");
    return Response.redirect(new URL(result.path,appOrigin()),303);
  } catch (error) {
    console.error("Payment callback failed",error instanceof InputError ? error.message : "Gateway response unavailable");
    return new Response("Payment validation temporarily unavailable.", { status:502 });
  }
}
