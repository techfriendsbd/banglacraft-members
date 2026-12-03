import { requireAccount, requireGuestAccount } from "../../../../lib/auth";
import { cashPreview, certificateName } from "../../../../lib/certificates";
import { check, idString, InputError, mayRead, query, restricted, type PortalRequest } from "../../../../lib/db";

function file(bytes: Buffer, type: string, name: string, inline = false) {
  return new Response(new Uint8Array(bytes),{ headers:{
    "Content-Type":type, "Content-Disposition":`${inline ? "inline" : "attachment"}; filename*=UTF-8''`+encodeURIComponent(name.replace(/[\x00-\x1F\x7F]/g,"_")),
    "Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff",
  } });
}
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const search = new URL(request.url).searchParams;
    const guest = search.get("application") === "1";
    const account = await (guest ? requireGuestAccount() : requireAccount());
    const id = idString((await context.params).id);
    const kind = search.get("type");
    const staffPreview = account.kind === "staff" && search.get("inline") === "1";
    check(!guest || !kind,"Document not found.",404);
    if (kind === "preview") {
      const [row] = await query<PortalRequest>("select * from requests where id=$1",[id]);
      check(row && row.kind === "cash-incentive" && row.signature && mayRead(account,row) && !restricted(account,row.kind),"Document not found.",404);
      return file(await cashPreview(row),"application/pdf","Cash Incentive Review Copy.pdf",staffPreview);
    }
    if (kind === "certificate") {
      const [record] = await query(`select c.company_id,c.kind,r.account_id from certificates c left join requests r on r.id=c.request_id where c.id=$1`,[id]);
      check(record && !restricted(account,record.kind) && (account.kind === "staff" || account.company_id === record.company_id || account.id === record.account_id),"Certificate not found.",404);
      const [asset] = await query("select document from certificates where id=$1",[id]);
      return file(asset.document,"application/pdf",certificateName(record.kind)+".pdf");
    }
    const [asset] = await query(`select a.company_id,a.name,a.mime,a.category,r.id,r.kind,r.state,r.account_id
      from assets a left join requests r on r.id=a.request_id where a.id=$1`,[id]);
    check(asset,"Document not found.",404);
    check(!guest || (asset.kind === "membership" && asset.account_id === account.id),"Document not found.",404);
    if (asset.id) check(mayRead(account,asset as PortalRequest) && !restricted(account,asset.kind),"Document not found.",404);
    else check(account.kind === "staff" || account.company_id !== null && account.company_id === asset.company_id,"Document not found.",404);
    const [data] = await query("select content from assets where id=$1",[id]);
    const image = ["image/jpeg","image/png"].includes(asset.mime);
    const portrait = image && asset.kind === "membership" && asset.category === "photo" && search.get("inline") === "1";
    const preview = staffPreview && (image || asset.mime === "application/pdf");
    return file(data.content,asset.mime,asset.name,portrait || preview);
  } catch (error) {
    if (error instanceof InputError) return new Response(error.message,{ status:error.status });
    console.error("Document download failed",error);
    return new Response("The document is temporarily unavailable.",{ status:500 });
  }
}
