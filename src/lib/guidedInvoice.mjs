// Carry only editable input. Currency, tax, numbering and save remain in Home.
export function guidedInput(bill,user) {
  if(typeof bill?.name!=="string" || typeof bill?.item!=="string")return null
  const name=bill.name.trim(), description=bill.item.trim()
  const rate=String(bill?.amount??"").trim()
  if(!user?.id || !user.workspace_id || !name || !description || name.length>200 ||
    description.length>500 || !/^\d{1,12}(\.\d{1,2})?$/.test(rate) || Number(rate)<=0) return null
  return {name,item:description,amount:rate,owner:user.id,workspace:user.workspace_id}
}
export function acceptGuide(input,user) {
  if(!input || input.workspace!==user?.workspace_id || input.owner!==user?.id)return null
  return guidedInput(input,user)
}
