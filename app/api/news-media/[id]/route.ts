import { currentAccount } from "../../../../lib/auth";
import { hasRole, query } from "../../../../lib/db";

export async function GET(_:Request, context:{params:Promise<{id:string}>}) {
  const {id} = await context.params;
  const account = await currentAccount();
  const editor = account && !account.must_change && hasRole(account,"admin");
  const [row] = await query<{photo:Buffer;photo_mime:string}>(`select photo,photo_mime from news
    where id=$1 and not deleted and (published or $2) and photo is not null`,[id,!!editor]);
  if (!row) return new Response(null,{status:404});
  return new Response(new Uint8Array(row.photo),{headers:{
    "Content-Type":row.photo_mime,"Cache-Control":"private, no-store"
  }});
}
