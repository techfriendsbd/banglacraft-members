import { readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";

const directory = process.argv[2];
if (!directory || !process.env.DATABASE_URL) throw new Error("Supply the extracted archive directory and DATABASE_URL.");
const json = async name => JSON.parse(await readFile(join(directory,name+".json"),"utf8"));
const posts = await json("news");
const media = await json("media");
const resources = new Set(["all-member-list","exporter-list","export-report0","executive-committee0","presidents-message0",
  "team0","team1","team2","team3","team4"]);
for (const post of posts) {
  for (const id of post.images) resources.add(id);
  for (const link of post.links) if (link.file) resources.add(link.file);
}
const client = new pg.Client({connectionString:process.env.DATABASE_URL});
await client.connect();
try {
  await client.query("begin");
  for (const id of resources) {
    if (!/^[a-z0-9-]+$/.test(id) || !media[id]?.startsWith("/wp-content/uploads/")) throw new Error("Invalid resource "+id);
    const data = await readFile(join(directory,"media",id));
    const signature = data.subarray(0,8).toString("hex");
    const mime = signature.startsWith("25504446") ? "application/pdf" :
      signature.startsWith("ffd8ff") ? "image/jpeg" :
      signature === "89504e470d0a1a0a" ? "image/png" :
      signature.startsWith("47494638") ? "image/gif" :
      data.toString("ascii",8,12)==="WEBP" ? "image/webp" : null;
    if (!mime) throw new Error("Unsupported format "+id);
    await client.query("insert into public_resources(id,legacy_path,mime,data) values ($1,$2,$3,$4) on conflict do nothing",
      [id,media[id],mime,data]);
  }
  for (const post of posts) {
    if (!/^post-\d+$/.test(post.id) || !post.title || !post.body) throw new Error("Invalid post "+post.id);
    await client.query(`insert into news(id,legacy_path,title,body,day,images,links,published)
      values ($1,$2,$3,$4,$5,$6,$7,true) on conflict do nothing`,
      [post.id,post.path,post.title,post.body,post.day,post.images,JSON.stringify(post.links)]);
  }
  await client.query("commit");
  console.log("Processed",posts.length,"posts and",resources.size,"resources.");
} catch (error) {
  await client.query("rollback");
  throw error;
} finally {
  await client.end();
}
