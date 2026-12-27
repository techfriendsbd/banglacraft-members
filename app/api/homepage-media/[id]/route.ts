import { currentAccount } from "../../../../lib/auth";
import { hasRole, query } from "../../../../lib/db";

export async function GET(_:Request, context:{params:Promise<{id:string}>}) {
  const {id} = await context.params;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return new Response(null,{status:404});
  const [row] = await query<{photo:Buffer;mime:string;visible:boolean}>("select photo,mime,visible from homepage where id=$1",[id]);
  if (!row) return new Response(null,{status:404});
  if (!row.visible) {
    const account = await currentAccount();
    if (!account || account.must_change || !hasRole(account,"operator")) return new Response(null,{status:404});
  }
  return new Response(new Uint8Array(row.photo),{headers:{"Content-Type":row.mime,"Cache-Control":"private, no-store"}});
}
