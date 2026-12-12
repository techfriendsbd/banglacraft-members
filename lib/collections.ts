// Request payments include the allocated amounts of cart payments. Manual dues
// ledger receipts are separate from portal payments and historical receipts.
export const collectionsLedger = `
  select case when r.kind='dues-settlement' then 'renewal' else r.kind end as kind,
    r.company_id,p.channel,p.amount,coalesce(p.receipt_date,(p.settled_at at time zone 'Asia/Dhaka')::date) as credited,
    (p.refunded_at at time zone 'Asia/Dhaka')::date as refunded
  from request_payments p join requests r on r.id=p.request_id join payments checkout on checkout.id=p.id
  where p.stage in ('credited','refund due','refunded') and checkout.gateway_test_amount is null
    and p.channel in ('online','cash')
  union all select 'renewal',company_id,'historical',amount,receipt_date,null from historical_receipts
  union all select 'renewal',l.company_id,'cash',-l.amount,(c.details->>'date')::date,null
    from membership_dues_ledger l join membership_dues_changes c on c.id=l.change_id where l.kind='receipt'
`;
