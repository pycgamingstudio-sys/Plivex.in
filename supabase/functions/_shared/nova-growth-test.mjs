// Compare a test with a holdout. Use contribution after returns and variable
// costs, excluding the separate campaign spend. Do not infer causal certainty.
export function campaignComparison(test,control,spend){
  for(const group of [test,control]){
    if(!Number.isSafeInteger(group?.size)||group.size<1||group.size>10000000||
      !Number.isSafeInteger(group.buyers)||group.buyers<0||group.buyers>group.size||
      !Number.isSafeInteger(group.contribution)||Math.abs(group.contribution)>1e12)return null;
  }
  if(!Number.isSafeInteger(spend)||spend<0||spend>1e12)return null;
  const product=BigInt(control.contribution)*BigInt(test.size);
  const divisor=BigInt(control.size);
  const baseline=Number((product+(product<0n?-1n:1n)*(divisor/2n))/divisor);
  const net=test.contribution-baseline-spend;
  if(!Number.isSafeInteger(net))return null;
  return {net,points:100*(test.buyers/test.size-control.buyers/control.size),baseline};
}
export function growthExperiment(input){
  const q=String(input??"").trim().toLowerCase().replace(/\s+/g," ").replace(/[.!?।]+$/,"");
  if(/^(?:growth experiment|14 day growth plan|repeat order experiment|growth experiment banao|bikri badhane ka test)$/.test(q)){
    const hi=/banao|bikri/.test(q);
    return (hi?
      "14 din ka test · 90 din se inactive, consent wale similar customers ko randomly do groups mein baantein. Ek ko reorder offer, doosre ko routine service. Din 7 par stock aur opt-outs dekhein. Loss limit par rokein. Din 14 par buyers aur returns ke baad contribution compare karein.":
      "14-day test · Randomly split similar opted-in customers inactive for 90 days. Test a reorder offer against routine service. Check stock and opt-outs on day 7. Stop at your loss limit. Compare buyers and contribution after returns on day 14.")+
      "\nExample · group size / buyers / contribution before campaign cost\nINR test 50 12 3000 control 50 8 2100 spend 400";
  }
  const match=/^(inr|usd|gbp|aed|cad|aud|sgd) test (\d+) (\d+) (-?\d+(?:\.\d{1,2})?) control (\d+) (\d+) (-?\d+(?:\.\d{1,2})?) spend (\d+(?:\.\d{1,2})?)$/.exec(q);
  if(!match)return null;
  const group=i=>({size:Number(match[i]),buyers:Number(match[i+1]),contribution:Math.round(Number(match[i+2])*100)});
  const result=campaignComparison(group(2),group(5),Math.round(Number(match[8])*100));
  if(!result)return "Check both group sizes, unique buyer counts, net contributions and campaign spend.";
  return "Based on your figures · Buyer rate difference "+result.points.toFixed(2)+" percentage points. Estimated incremental contribution after campaign spend "+
    match[1].toUpperCase()+" "+(result.net/100).toFixed(2)+". "+(result.net>0?"Repeat with a larger randomized group before scaling.":"Pause expansion and review costs and returns.")+
    " Control contribution is scaled to the test group size. This alone does not prove causation.";
}
