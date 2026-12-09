import { requireAccount, requireGuestAccount } from "../../../../lib/auth";
import { cashPreview, certificateName } from "../../../../lib/certificates";
import { check, idString, InputError, mayRead, query, reference, restricted, type PortalRequest } from "../../../../lib/db";

function file(bytes: Buffer, type: string, name: string, inline = false, options?: { headers: Record<string,string>; status?: number }) {
  return new Response(new Uint8Array(bytes),{ status:options?.status, headers:{
    "Content-Type":type, "Content-Disposition":`${inline ? "inline" : "attachment"}; filename*=UTF-8''`+encodeURIComponent(name.replace(/[\x00-\x1F\x7F]/g,"_")),
    "Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff", ...options?.headers,
  } });
}

const pdfRangeHeaders = { "Accept-Ranges":"bytes", "Cache-Control":"private, no-store, no-transform" };

function pdfRange(header: string | null, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header ?? "");
  if (!match) return;
  const [,first,last] = match;
  if ((!first && !last) || (first && last && Number(last)<Number(first))) return;
  const start = first ? Number(first) : Math.max(0,size-Number(last));
  const end = first && last ? Math.min(Number(last),size-1) : size-1;
  return {start,end};
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const search = new URL(request.url).searchParams;
    const guest = search.get("application") === "1";
    const account = await (guest ? requireGuestAccount() : requireAccount());
    const id = idString((await context.params).id);
    const kind = search.get("type");
    const preview = search.get("inline") === "1";
    check(!guest || !kind,"Document not found.",404);
    if (kind === "preview") {
      const [row] = await query<PortalRequest>("select * from requests where id=$1",[id]);
      check(row && row.kind === "cash-incentive" && row.signature && mayRead(account,row) && !restricted(account,row.kind),"Document not found.",404);
      return file(await cashPreview(row),"application/pdf",`Cash Incentive Review Copy - ${reference(row.id)}.pdf`,preview);
    }
    if (kind === "certificate") {
      const [record] = await query(`select c.company_id,c.kind,c.request_id,r.account_id from certificates c left join requests r on r.id=c.request_id where c.id=$1`,[id]);
      check(record && !restricted(account,record.kind) && (account.kind === "staff" || account.company_id === record.company_id || account.id === record.account_id),"Certificate not found.",404);
      const [asset] = await query("select document from certificates where id=$1",[id]);
      return file(asset.document,"application/pdf",`${certificateName(record.kind)} - ${reference(record.request_id ?? id)}.pdf`);
    }
    const [asset] = await query(`select a.company_id,a.name,a.mime,r.id,r.kind,r.state,r.account_id,octet_length(a.content) as size
      from assets a left join requests r on r.id=a.request_id where a.id=$1`,[id]);
    check(asset,"Document not found.",404);
    check(!guest || (asset.kind === "membership" && asset.account_id === account.id),"Document not found.",404);
    if (asset.id) check(mayRead(account,asset as PortalRequest) && !restricted(account,asset.kind),"Document not found.",404);
    else check(account.kind === "staff" || account.company_id !== null && account.company_id === asset.company_id,"Document not found.",404);
    const inline = preview && ["image/jpeg","image/png","application/pdf"].includes(asset.mime);
    const inlinePdf = inline && asset.mime === "application/pdf";
    const range = inlinePdf && !request.headers.has("If-Range") ? pdfRange(request.headers.get("Range"),asset.size) : undefined;
    if (range && range.start>range.end) {
      return new Response(null,{status:416,headers:{...pdfRangeHeaders,"Content-Range":`bytes */${asset.size}`}});
    }
    const [data] = range
      ? await query<{content:Buffer}>("select substring(content from $2::integer for $3::integer) as content from assets where id=$1",
        [id,range.start+1,range.end-range.start+1])
      : await query<{content:Buffer}>("select content from assets where id=$1",[id]);
    check(data,"Document not found.",404);
    if (range) {
      return file(data.content,asset.mime,asset.name,true,{status:206,headers:{
        ...pdfRangeHeaders,"Content-Range":`bytes ${range.start}-${range.end}/${asset.size}`,
      }});
    }
    const options = inlinePdf ? {headers:pdfRangeHeaders} : undefined;
    return file(data.content,asset.mime,asset.name,inline,options);
  } catch (error) {
    if (error instanceof InputError) return new Response(error.message,{ status:error.status });
    console.error("Document download failed",error);
    return new Response("The document is temporarily unavailable.",{ status:500 });
  }
}
