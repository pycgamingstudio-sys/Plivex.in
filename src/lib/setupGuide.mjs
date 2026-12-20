export function advanceGuide(ids,state,index,skip,staff=false) {
  if(staff)return {finished:true,index:0,skipped:[]}
  const key=ids[index]
  const skipped=ids.filter(id=>id===key?skip:state.skipped?.includes(id))
  const finished=Boolean(state.finished || index===ids.length-1)
  const pending=ids.findIndex(id=>skipped.includes(id))
  return {finished,index:finished?Math.max(0,pending):index+1,skipped}
}

export function restoreSupply(value) {
  return ["goods","services","both"].includes(value)?value:"both"
}
