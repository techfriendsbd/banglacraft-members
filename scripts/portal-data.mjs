import { readFile } from "node:fs/promises";
import { randomBytes, scryptSync } from "node:crypto";
import { parse } from "csv-parse/sync";
import pg from "pg";

const [command] = process.argv.slice(2);
const { DATABASE_URL, PORTAL_TEST } = process.env;
if (!DATABASE_URL || !["register","fixtures","staff"].includes(command)) {
  throw new Error("Supply DATABASE_URL and one of register, fixtures or staff. Register and staff read CSV from stdin.");
}
if (command === "fixtures" && PORTAL_TEST !== "1") throw new Error("Fixtures require PORTAL_TEST=1.");
const csv = (text) => parse(text,{ columns:true,bom:true,skip_empty_lines:true });
const input = async () => {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return text;
};
const hash = (password) => {
  const salt = randomBytes(16).toString("hex");
  return salt+":"+scryptSync(password,salt,32).toString("hex");
};
const roles = ["vendor","admin","operator","reviewer","approver","superadmin"];
const test = command === "fixtures";
const manual = test && process.env.PORTAL_MANUAL_TEST === "1";
const register = command === "register" ? csv(await input()) : test ? csv(await readFile("fixtures/development/members.csv","utf8")) : [];
const staff = command === "staff" ? csv(await input()) : test ? csv(await readFile("fixtures/development/staff.csv","utf8")) : [];
const sampleSignature = manual ? await readFile("fixtures/development/test-signature.png") : null;
const dhaka = new Intl.DateTimeFormat("en-CA",{ timeZone:"Asia/Dhaka",year:"numeric",month:"numeric" }).formatToParts();
const yearEnding = Number(dhaka.find(part=>part.type==="year")?.value) + (Number(dhaka.find(part=>part.type==="month")?.value)>=7 ? 1 : 0);
if (command === "register" && (register.length!==674 || new Set(register.map(row=>row.member_id)).size!==674 ||
  register.some(row=>!/^\d{4}$/.test(row.member_id) || Number(row.member_id)<1 || Number(row.member_id)>674 || !row.organization_source || !row.representative_source))) {
  throw new Error("The authorized register must contain all 674 records, with IDs 0001–0674.");
}
const client = new pg.Client({ connectionString:DATABASE_URL });
let imported = 0;
let roster = 0;
await client.connect();
try {
  await client.query("begin");
  await client.query("select pg_advisory_xact_lock(41723062)");
  for (const row of register) {
    const { rowCount } = await client.query("select 1 from memberships where serial=$1",[row.member_id]);
    if (rowCount) continue;
    const email = manual && row.member_id === "0002" ? "cane@example.test" : row.contact_email?.trim().toLowerCase() || null;
    const profile = {
      phone:row.phone_source,website:row.website_source,products:row.product_line_source,
      representative:row.representative_source,email,emailState:row.contact_email_state,
      source:{ enrolled:row.enrolled_on_source,phone:row.phone_source,email:row.email_source,candidates:row.email_candidates },
    };
    if (manual) Object.assign(profile,{ address:"5 Sample Craft Lane, Dhaka",title:"Owner",phone:`0170000${row.member_id}` });
    const { rows:[company] } = await client.query("insert into companies(name,profile) values($1,$2) returning id",[row.organization_source,profile]);
    const year = manual && row.member_id === "0001" ? yearEnding : manual && row.member_id === "0002" ? yearEnding-1 :
      test && row.paid_through_year ? Number(row.paid_through_year.slice(0,4))+1 : null;
    await client.query("insert into memberships(serial,company_id,category,status,paid_through,enrolled_on) values($1,$2,$3,$4,$5,$6)",
      [row.member_id,company.id,test ? row.membership_category : null,test ? row.membership_status : "unverified",year,
        /^\d{4}-\d{2}-\d{2}$/.test(row.enrolled_on_source) ? row.enrolled_on_source : null]);
    const enabled = test && (manual || ["0001","0003"].includes(row.member_id));
    await client.query("insert into accounts(username,name,email,password,must_change,kind,company_id,enabled,email_verified) values($1,$2,$3,$4,true,'member',$5,$6,$6)",
      [row.member_id,row.representative_source,email,enabled ? hash("TestMember!12345") : null,company.id,enabled]);
    if (sampleSignature && row.member_id === "0001") {
      const { rows:[asset] } = await client.query(`insert into assets(company_id,category,name,mime,content)
        values($1,'signature','Sample authorized signature.png','image/png',$2) returning id`,[company.id,sampleSignature]);
      await client.query("update companies set signature=$2 where id=$1",[company.id,asset.id]);
    }
    imported++;
  }
  for (const person of staff) {
    const email = person.email?.trim().toLowerCase();
    const staffUsername = person.staff_username?.trim() || null;
    const phone = person.phone?.trim() || null;
    const assignments = person.roles?.split("|") || [];
    const office = person.office?.trim().toLowerCase() || null;
    const password = test ? "TestStaff!12345" : person.temporary_password;
    if (assignments.includes("superadmin") && (assignments.length!==1 || office)) {
      throw new Error("Super Admin must be the only role and cannot hold a signing office.");
    }
    if ((staffUsername && !/^[A-Za-z0-9][A-Za-z0-9._-]{7,63}$/.test(staffUsername)) || !person.name || !email || email.length>180 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !assignments.length ||
      assignments.some(role=>!roles.includes(role)) || ![null,"secretary","president"].includes(office) ||
      (phone && !/^\+?[0-9][0-9 ()-]{5,24}$/.test(phone)) || !password || password.length<8 || password.length>128) throw new Error("Check the staff roster fields.");
    const result = await client.query(`insert into accounts(username,name,email,password,must_change,enabled,kind,roles,office,staff_username,phone)
      values($1,$2,$1,$3,$4,true,'staff',$5,$6,$7,$8) on conflict(username) do update
      set staff_username=coalesce(excluded.staff_username,accounts.staff_username), phone=coalesce(excluded.phone,accounts.phone)
      where accounts.kind='staff' and (
        (excluded.staff_username is not null and accounts.staff_username is distinct from excluded.staff_username)
        or (excluded.phone is not null and accounts.phone is distinct from excluded.phone))`,
      [email,person.name,hash(password),!test,assignments,office,staffUsername,phone]);
    roster += result.rowCount;
  }
  await client.query("commit");
} catch (error) {
  await client.query("rollback");
  throw error;
} finally { await client.end(); }
console.log(`Imported ${imported} member records and ${roster} staff records.`);
