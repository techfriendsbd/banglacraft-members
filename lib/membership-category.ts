import { isoDate, query } from "./db";

export async function promoteAssociateMembers(now = new Date()) {
  await query(`with promoted as (
    update memberships set category='ordinary'
    where category='associate' and ordinary_on <= $1::date
    returning company_id,ordinary_on
  )
  insert into audit(company_id,role,action,detail)
  select company_id,'system','Membership changed to Ordinary',
    jsonb_build_object('previousCategory','associate','category','ordinary','effectiveOn',ordinary_on)
  from promoted`,[isoDate(now)]);
}
