// PayU is retired. India checkout is handled by Cashfree; enabled international workspaces use Paddle.
Deno.serve((req: Request) => new Response(JSON.stringify({error:"PayU checkout has been retired. India subscriptions use Cashfree; international subscriptions use Paddle.",code:"PAYU_RETIRED"}),{status:410,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}}));
