import type { PoolClient } from "pg";
import { check, checkField, hasRole, isSuperAdmin, query, transaction, type Account } from "./db";

export function canManageCashFees(account:Account) {
  return isSuperAdmin(account) || hasRole(account,"admin","vendor") ||
    (account.kind==="staff" && account.office==="secretary");
}

export async function cashDeclarationThreshold(client?:PoolClient) {
  const statement = "select percentage from cash_declaration_settings where id=1";
  const [setting] = client ? (await client.query<{percentage:number}>(statement+" for share")).rows :
    await query<{percentage:number}>(statement);
  return setting?.percentage ?? null;
}

export async function saveCashDeclarationThreshold(account:Account, value:unknown) {
  check(hasRole(account,"admin"),"An Admin is required to change the Cash Incentive declaration.",403);
  const text = String(value ?? "").trim();
  checkField(/^[0-9]{1,2}$/.test(text),"percentage","Enter a whole percentage from 0 to 99.");
  const percentage = Number(text);
  await transaction(async client=>{
    const {rowCount} = await client.query(`insert into cash_declaration_settings(id,percentage) values(1,$1)
      on conflict(id) do update set percentage=excluded.percentage
      where cash_declaration_settings.percentage<>excluded.percentage`,[percentage]);
    if (rowCount) await client.query(`insert into audit(actor,role,action,detail) values($1,'admin','Cash Incentive declaration updated',$2)`,
      [account.id,JSON.stringify({percentage})]);
  });
  return {percentage};
}
