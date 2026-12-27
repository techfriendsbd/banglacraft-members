import sharp from "sharp";
import { check, hasRole, idString, query, transaction, type Account } from "./db";
import { documentMime } from "./field-validation";

export const homeSections = {
  slider: "Slider",
  members: "Featured Members",
  partners: "Partners",
};
export type HomeSection = keyof typeof homeSections;
export type HomeItem = {
  id:string;
  section:HomeSection;
  title:string;
  bangla:string;
  alt:string;
  href:string;
  contain:boolean;
  visible:boolean;
  revision:number;
};

export function homeItems(section?:HomeSection) {
  return query<HomeItem>("select id,section,title,bangla,alt,href,contain,visible,revision "+
    "from homepage where case when $1::text is null then visible else section=$1 end order by position",[section ?? null]);
}

function validLink(href:string) {
  if (!href) return true;
  if (href.includes("\\") || /[\x00-\x20\x7f]/.test(href)) return false;
  if (href.startsWith("/")) return !href.startsWith("//");
  if (!/^https?:\/\//i.test(href)) return false;
  try {
    const url = new URL(href);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

async function imageUpload(file:FormDataEntryValue|null) {
  if (!(file instanceof File) || !file.size) return null;
  check(file.size<=8*1024*1024,"Choose an image up to 8 MiB.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const mime = documentMime(bytes) || (bytes.toString("ascii",0,4)==="RIFF" && bytes.toString("ascii",8,12)==="WEBP" ? "image/webp" : "");
  check(["image/png","image/jpeg","image/webp"].includes(mime),"Choose a JPEG, PNG or WebP image.");
  try {
    const image = sharp(bytes,{limitInputPixels:24000000,failOn:"error"});
    const info = await image.metadata();
    if (info.pages && info.pages>1) throw new Error();
    await image.raw().toBuffer();
  } catch {
    check(false,"Choose a readable, still image with at most 24 million pixels.");
  }
  return {bytes,mime};
}

export async function saveHomepage(account:Account,form:FormData) {
  check(hasRole(account,"operator"),"Only Operators can edit the homepage.",403);
  const value = (field:string) => String(form.get(field) ?? "").trim();
  const section = value("section");
  check(Object.hasOwn(homeSections,section),"Choose a homepage section.");
  const action = value("action");
  check(["save","delete","up","down","show","hide"].includes(action),"Choose an action.");
  const id = value("id") ? idString(value("id")) : null;
  const revision = Number(value("revision"));
  if (id) check(Number.isSafeInteger(revision) && revision>0,"Reload the page before editing.");
  else check(action==="save","Choose an entry first.");
  const title = value("title");
  const bangla = value("bangla");
  const alt = value("alt");
  const href = value("href");
  const photo = action==="save" ? await imageUpload(form.get("photo")) : null;
  if (action==="save") {
    check(section==="slider" || title,"Enter the organization name.");
    check(title.length<=140 && bangla.length<=140 && alt.length<=300,"Shorten the caption, name or image description.");
    check(alt || title || bangla,"Describe the image.");
    check(href.length<=2048 && validLink(href),"Use a full web address or a site path starting with /.");
    check(id || photo,"Choose an image.");
  }
  return transaction(async client => {
    await client.query("select pg_advisory_xact_lock(41723064)");
    const {rows} = await client.query<HomeItem & {position:number}>(
      "select id,position,revision from homepage where section=$1 order by position",[section]);
    const index = rows.findIndex(row=>row.id===id);
    const current = rows[index];
    check(!id || current?.revision===revision,"This entry changed. Reload the page before saving.",409);
    if (action==="delete") {
      await client.query("delete from homepage where id=$1",[id]);
    } else if (action==="up" || action==="down") {
      const neighbor = rows[index+(action==="up" ? -1 : 1)];
      check(neighbor?.id===value("neighbor") && neighbor.revision===Number(value("neighborRevision")),
        "The order changed. Reload the page before moving this entry.",409);
      await client.query("update homepage set position=case when id=$1 then $3::int else $4::int end, "+
        "revision=revision+1,updated_by=$5 where id in ($1,$2)",
        [id,neighbor.id,neighbor.position,current.position,account.id]);
    } else if (action==="show" || action==="hide") {
      await client.query("update homepage set visible=$2,revision=revision+1,updated_by=$3 where id=$1",
        [id,action==="show",account.id]);
    } else {
      const values = [title,bangla,alt||title||bangla,href,section!=="slider" || form.has("contain"),form.has("visible"),
        photo?.bytes ?? null,photo?.mime ?? null,account.id];
      if (id) {
        await client.query("update homepage set title=$1,bangla=$2,alt=$3,href=$4,contain=$5,visible=$6, "+
          "photo=coalesce($7,photo),mime=coalesce($8,mime),updated_by=$9,revision=revision+1 where id=$10",[...values,id]);
      } else {
        await client.query("insert into homepage(title,bangla,alt,href,contain,visible,photo,mime,updated_by,section,position) "+
          "values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(select coalesce(max(position),0)+1 from homepage))",[...values,section]);
      }
    }
    return {ok:true};
  });
}
