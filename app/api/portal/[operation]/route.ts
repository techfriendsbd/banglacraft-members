import { saveHomepage } from "../../../../lib/homepage";
import { saveStory } from "../../../../lib/news";
import { cancelRenewal } from "../../../../lib/membership-dues";
import { decideDuesChange, proposeDuesChange, sendSettlementLink } from "../../../../lib/membership-dues-approval";
import { activateStaffSignatures, saveStaffAccount } from "../../../../lib/staff";
import { signatureLimit } from "../../../../lib/field-validation";
import { after } from "next/server";
import { changePassword, recovery, register, rateLimit, requireAccount, requireGuestAccount, signIn, signOut, verifyCode } from "../../../../lib/auth";
import { appOrigin, check, checkField, InputError } from "../../../../lib/db";
import { cashAction, confirmTestPayment, requestOfficePayment, startMembershipSandbox, startPayment, startSettlementCheckout } from "../../../../lib/payments";
import { issueRequests } from "../../../../lib/certificates";
import { saveCashDeclarationThreshold } from "../../../../lib/cash-settings";
import { saveCashBuyer } from "../../../../lib/cash-buyers";
import { editFee, markRead, save, submit, updateRequest, upload, uploadLimit } from "../../../../lib/workflow";
import { historical, memberSignature, updateMember } from "../../../../lib/register";

export async function POST(request: Request, context: { params: Promise<{ operation: string }> }) {
  const { operation } = await context.params;
  try {
    check(request.headers.get("origin") === appOrigin(), "This form must be submitted from the portal.",403);
    const ip = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
    const uploading = operation === "upload" || operation === "application-upload";
    const staffUpload = operation === "staff-accounts" && request.headers.get("content-type")?.startsWith("multipart/form-data");
    const maxBytes = ["news","homepage"].includes(operation) ? 8*1024*1024+256*1024 :
      uploading || ["historical","member-signature"].includes(operation) ? uploadLimit+256*1024 :
      staffUpload ? signatureLimit+256*1024 : 160000;
    const length = Number(request.headers.get("content-length"));
    check(length > 0 && length <= maxBytes,"This submission exceeds the allowed size.",413);
    if (operation==="homepage") {
      const account = await requireAccount();
      return Response.json(await saveHomepage(account,await request.formData()));
    }
    if (operation==="news") {
      const account = await requireAccount();
      return Response.json(await saveStory(account,await request.formData()));
    }
    if (uploading) {
      const account = await (operation === "application-upload" ? requireGuestAccount() : requireAccount());
      const form = await request.formData();
      const file = form.get("file");
      const category = String(form.get("category"));
      checkField(file instanceof File,`file-${category}`,"Choose a file to upload.");
      return Response.json(await upload(account,form.get("id"),category,file));
    }
    if (operation === "historical" || operation === "member-signature") {
      const account = await requireAccount();
      const form = await request.formData();
      return Response.json(await (operation === "historical" ? historical : memberSignature)(account,form));
    }
    if (staffUpload) {
      const actor = await requireAccount("staff-accounts");
      const form = await request.formData();
      return Response.json(await saveStaffAccount(actor,{
        ...Object.fromEntries(form),roles:form.getAll("roles"),enabled:form.has("enabled"),transfer:form.has("transfer"),
      }));
    }
    const body = await request.json();
    check(body && typeof body === "object" && !Array.isArray(body),"Enter valid form details.");
    if (operation === "sign-in" || operation === "backoffice-sign-in") {
      return Response.json(await signIn(body,ip,operation === "backoffice-sign-in"));
    }
    if (operation === "register") return Response.json(await register(body,ip));
    if (operation === "recover") return Response.json(await recovery(body,ip));
    if (operation === "code") return Response.json(await verifyCode(body,ip));
    if (operation === "password") return Response.json(await changePassword(body));
    if (operation === "sign-out") return Response.json(await signOut(body.backOffice===true));
    if (operation === "staff-accounts") return Response.json(await saveStaffAccount(await requireAccount("staff-accounts"),body));
    if (operation === "activate-staff-signatures") return Response.json(await activateStaffSignatures(await requireAccount("staff-accounts")));
    if (operation === "fees") return Response.json(await editFee(await requireAccount("fees"),body));
    if (operation === "application-save") {
      return Response.json(await save(await requireGuestAccount(),{ ...body,kind:"membership" }));
    }
    if (operation==="settlement-checkout") {
      await rateLimit("settlement-checkout",ip,30);
      return Response.json(await startSettlementCheckout(String(body.token || "")));
    }
    const guestOperation = ["application-submit","application-checkout","application-test-checkout","application-sandbox-checkout","application-office-payment"].includes(operation);
    const account = await (guestOperation ? requireGuestAccount() : requireAccount());
    if (operation === "save") return Response.json(await save(account,body));
    if (operation === "submit" || operation === "application-submit") return Response.json(await submit(account,body));
    if (operation === "application-sandbox-checkout") return Response.json(await startMembershipSandbox(account,body.id));
    if (operation === "office-payment" || operation === "application-office-payment") return Response.json(await requestOfficePayment(account,body));
    if (operation === "checkout" || operation === "application-checkout") return Response.json(await startPayment(account,body));
    if (operation === "test-checkout" || operation === "application-test-checkout") {
      const { path,issuingIds } = await confirmTestPayment(account,body);
      if (issuingIds.length) after(() => issueRequests(issuingIds));
      return Response.json({ path });
    }
    if (operation === "read") return Response.json(await markRead(account));
    if (operation === "cash-buyer") return Response.json(await saveCashBuyer(account,body));
    if (operation === "cash-settings") return Response.json(await saveCashDeclarationThreshold(account,body.percentage));
    if (operation==="dues-proposal") return Response.json(await proposeDuesChange(account,body));
    if (operation==="dues-decision") {
      const result = await decideDuesChange(account,body);
      const id = result.mailId;
      if (id) after(()=>sendSettlementLink(id).catch(error=>console.error("Dues settlement delivery could not complete",error)));
      return Response.json({path:result.path});
    }
    if (operation==="cancel-renewal") return Response.json(await cancelRenewal(account,body.id));
    if (operation === "member") return Response.json(await updateMember(account,body));
    if (operation === "cash") {
      const { id,issuingIds } = await cashAction(account,body);
      if (issuingIds.length) after(() => issueRequests(issuingIds));
      return Response.json({ path:`/portal/request/${id}`,issuing:issuingIds.length > 0 });
    }
    if (operation === "decision") {
      const result = await updateRequest(account,body);
      if (result.issuing) after(() => issueRequests([result.id]));
      return Response.json({ path:result.path,issuing:result.issuing });
    }
    throw new InputError("This operation is unavailable.",404);
  } catch (error) {
    if (error instanceof InputError) return Response.json({ error:error.message,fields:error.fields },{ status:error.status });
    if (error instanceof Error && "code" in error && error.code === "23505") {
      const message = "This value already belongs to an existing record.";
      const constraint = "constraint" in error ? error.constraint : undefined;
      const name = operation==="staff-accounts" && constraint==="unique_staff_username" ? "username" :
        ["staff-accounts","member"].includes(operation) && ["active_account_email","accounts_username_key"].includes(String(constraint)) ? "email" : undefined;
      return Response.json({ error:message,fields:name ? [{name,message}] : undefined },{status:409});
    }
    if (error instanceof Error && "code" in error && ["22007","22008"].includes(String(error.code))) return Response.json({ error:"Enter a valid calendar date." },{ status:400 });
    console.error("Portal operation failed",error);
    return Response.json({ error:"The request could not be saved. Please try again." },{ status:500 });
  }
}
