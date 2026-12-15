import type { PoolClient } from "pg";
import { check, checkField, checkFields, idString, query, type Account } from "./db";
import { cashBuyerFieldIssues, selectCashBuyerMessage } from "./request-validation";

export type CashBuyer = {id:string; buyer:string; buyerAddress:string; bank:string; bankAddress:string};

const buyerColumns = 'id,buyer,buyer_address as "buyerAddress",bank,bank_address as "bankAddress"';

function memberCompany(account:Account) {
  check(account.kind==="member" && account.company_id,"Only members can manage saved buyers.",403);
  return account.company_id;
}

export function cashBuyers(account:Account) {
  return query<CashBuyer>(`select ${buyerColumns} from cash_buyers where company_id=$1 order by lower(buyer),id`,[memberCompany(account)]);
}

export async function cashBuyer(account:Account,id:unknown) {
  const company = memberCompany(account);
  const [buyer] = await query<CashBuyer>(`select ${buyerColumns} from cash_buyers where company_id=$1 and id=$2`,[company,idString(id)]);
  check(buyer,"Buyer not found.",404);
  return buyer;
}

export async function saveCashBuyer(account:Account,body:Record<string,unknown>) {
  const company = memberCompany(account);
  checkFields(cashBuyerFieldIssues(body));
  const values = [company,...[body.buyer,body.buyerAddress,body.bank,body.bankAddress].map(value=>(value as string).trim())];
  const [buyer] = body.id===undefined
    ? await query<{id:string}>(`insert into cash_buyers(company_id,buyer,buyer_address,bank,bank_address)
        values($1,$2,$3,$4,$5) returning id`,values)
    : await query<{id:string}>(`update cash_buyers set buyer=$2,buyer_address=$3,bank=$4,bank_address=$5
        where company_id=$1 and id=$6 returning id`,[...values,idString(body.id)]);
  check(buyer,"Buyer not found.",404);
  return buyer;
}

export async function requestCashBuyer(client:PoolClient,account:Account,id:unknown) {
  const company = memberCompany(account);
  checkField(typeof id==="string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id),"cashBuyerId",selectCashBuyerMessage);
  const {rows:[buyer]} = await client.query<CashBuyer>(
    `select ${buyerColumns} from cash_buyers where company_id=$1 and id=$2`,[company,id],
  );
  checkField(buyer,"cashBuyerId",selectCashBuyerMessage);
  return buyer;
}
