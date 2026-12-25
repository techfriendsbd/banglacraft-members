import { query } from "../../../../lib/db";

export async function GET(_:Request, context:{params:Promise<{id:string}>}) {
  const {id} = await context.params;
  const [asset] = await query<{data:Buffer;mime:string}>(`select data,mime from public_resources
    where id=$1 and (id !~ '^[a-f0-9]{64}$' or exists (
      select 1 from news where published and not deleted and
        ($1=any(images) or links @> jsonb_build_array(jsonb_build_object('file',$1::text)))
    ))`,[id]);
  if (!asset) return new Response(null,{status:404});
  return new Response(new Uint8Array(asset.data),{headers:{
    "Content-Type":asset.mime, "Cache-Control":"no-store",
    "Content-Security-Policy":"default-src 'none'; sandbox"
  }});
}
