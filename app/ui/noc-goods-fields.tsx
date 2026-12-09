"use client";

import { useRef, useState } from "react";
import { nocGoodsCellLimit, nocGoodsColumns, nocGoodsLimit, type NocGoodsRow } from "../../lib/noc-goods";

export function NocGoodsFields({ initial }: {initial:NocGoodsRow[]}) {
  const [rows,setRows] = useState<{id:number;values?:NocGoodsRow}[]>(() => initial.map((values,id)=>({id,values})));
  const nextId = useRef(initial.length);
  return <fieldset className="goods-group">
    <legend>Description of goods</legend>
    <p className="muted">Check each row against the signed application. Include the units and currency shown in the source.</p>
    <input type="hidden" name="nocGoodsEdited" value="1"/>
    {rows.length>0 && <div className="table-scroll"><table className="noc-goods-table">
      <thead><tr>{nocGoodsColumns.map(column=><th key={column.key} scope="col">{column.label}</th>)}<th scope="col">Actions</th></tr></thead>
      <tbody>{rows.map(({id,values},index)=><tr key={id}>
        {nocGoodsColumns.map(({key,label})=><td key={key}>
          <input name={`nocGoods-${key}`} aria-label={`${label}, row ${index+1}`} maxLength={nocGoodsCellLimit}
            defaultValue={values?.[key] || ""}/>
        </td>)}
        <td><button className="text-link" type="button" onClick={()=>setRows(current=>current.filter(row=>row.id!==id))}
          aria-label={`Remove goods row ${index+1}`}>Remove</button></td>
      </tr>)}</tbody>
    </table></div>}
    <button className="btn btn-outline" type="button" disabled={rows.length>=nocGoodsLimit} onClick={()=>{
      const id = nextId.current++;
      setRows(current=>[...current,{id,values:undefined}]);
    }}>Add goods row</button>
  </fieldset>;
}
