export const nocGoodsColumns = [
  {key:"description",label:"Description of goods"},
  {key:"hsCode",label:"HS code"},
  {key:"quantity",label:"Quantity / net weight"},
  {key:"unitValue",label:"Import value per unit"},
  {key:"totalValue",label:"Total import value"},
] as const;

export type NocGoodsRow = Record<typeof nocGoodsColumns[number]["key"],string>;
export const nocGoodsLimit = 25;
export const nocGoodsCellLimit = 240;

export function cleanNocGoods(value:unknown): NocGoodsRow[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0,nocGoodsLimit).flatMap(item=>{
    if (!item || typeof item !== "object") return [];
    const row = Object.fromEntries(nocGoodsColumns.map(({key})=>{
      const cell = item[key];
      return [key,typeof cell === "string" ? cell.trim().slice(0,nocGoodsCellLimit) : ""];
    })) as NocGoodsRow;
    return Object.values(row).some(Boolean) ? [row] : [];
  });
}

export function readNocGoods(value:unknown): NocGoodsRow[] {
  if (typeof value !== "string") return [];
  try { return cleanNocGoods(JSON.parse(value)); } catch { return []; }
}
