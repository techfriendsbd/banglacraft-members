import { hashPassword, minimumPasswordLength, newPassword, validEmail } from "./auth";
import { check, idString, isSuperAdmin, query, staffingRoles, transaction, type Account } from "./db";

type StaffRecord = {
  id: string;
  name: string;
  email: string;
  staff_username: string | null;
  phone: string | null;
  roles: string[];
  office: string | null;
  enabled: boolean;
};
const managed = "kind='staff' and not ('superadmin'=any(roles))";
const fields = "id,name,email,staff_username,phone,roles,office,enabled";

export async function listStaff(actor: Account) {
  check(isSuperAdmin(actor),"Super Admin access is required.",403);
  return query<StaffRecord>(`select ${fields} from accounts where ${managed} order by lower(name),id`);
}

export async function staffRecord(actor: Account, id: string) {
  check(isSuperAdmin(actor),"Super Admin access is required.",403);
  const [staff] = await query<StaffRecord>(`select ${fields} from accounts where id=$1 and ${managed}`,[idString(id)]);
  return staff;
}

export async function saveStaffAccount(actor: Account, body: Record<string,unknown>) {
  check(isSuperAdmin(actor),"Super Admin access is required.",403);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const roles = [...new Set(Array.isArray(body.roles) ? body.roles : [])];
  const enabled = body.enabled === true;
  check(name && name.length<=180 && validEmail(email),"Enter a name and valid work email address.");
  check(!username || /^[A-Za-z0-9][A-Za-z0-9._-]{7,63}$/.test(username),"Use a username of 8 to 64 characters starting with a letter or digit.");
  check(!phone || /^\+?[0-9][0-9 ()-]{5,24}$/.test(phone),"Enter a valid phone number.");
  check(roles.length && roles.every(role=>staffingRoles.some(available=>available===role)),"Select one or more staff roles.");
  const password = body.password || !body.id ? hashPassword(newPassword(body.password,minimumPasswordLength("staff"))) : null;
  await transaction(async client=>{
    let staff: StaffRecord;
    let prior: StaffRecord | undefined;
    if (body.id) {
      const result = await client.query<StaffRecord>(`select ${fields} from accounts where id=$1 and ${managed} for update`,[idString(body.id)]);
      prior = result.rows[0];
      check(prior,"Staff record not found.",404);
      const updated = await client.query<StaffRecord>(`update accounts set username=$2,email=$2,name=$3,staff_username=$4,phone=$5,
        roles=$6,enabled=$7,password=coalesce($8,password),must_change=must_change or $8 is not null
        where id=$1 returning ${fields}`,[prior.id,email,name,username || null,phone || null,roles,enabled,password]);
      staff = updated.rows[0];
      await client.query("delete from sessions where account_id=$1",[staff.id]);
      await client.query("delete from challenges where account_id=$1",[staff.id]);
    } else {
      const created = await client.query<StaffRecord>(`insert into accounts(username,email,name,staff_username,phone,roles,enabled,password,kind)
        values($1,$1,$2,$3,$4,$5,$6,$7,'staff') returning ${fields}`,[email,name,username || null,phone || null,roles,enabled,password]);
      staff = created.rows[0];
    }
    await client.query("insert into audit(actor,role,action,detail) values($1,'superadmin',$2,$3)",
      [actor.id,prior ? "Staff account updated" : "Staff account created",JSON.stringify({
        account:staff.id, previousRoles:prior?.roles, roles:staff.roles, enabled:staff.enabled, temporaryPasswordSet:Boolean(password),
      })]);
  });
  return { path:"/portal/staff" };
}
