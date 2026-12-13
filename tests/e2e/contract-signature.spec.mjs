import { test, expect } from "@playwright/test";

for (const method of ["type","draw"]) {
  test("A signer reviews the contract on a phone and confirms with "+method, async ({page})=>{
    const token="a".repeat(64);
    let signed=null;
    await page.setViewportSize({width:393,height:852});
    await page.route("https://plivex-fixture.invalid/**",async route=>{
      if (route.request().method()==="OPTIONS") return route.fulfill({status:204,headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST,GET,OPTIONS"}});
      if (!route.request().url().endsWith("/workspace-platform")) return route.fulfill({json:[],headers:{"access-control-allow-origin":"*"}});
      const body=route.request().postDataJSON();
      expect(body.token).toBe(token);
      if(body.action==="contract.complete") signed=body;
      await route.fulfill({json:body.action==="contract.preview"?{ok:true,title:"Delivery agreement",body:"Deliver six units by Friday.",revision:1,documentHash:token,signerName:"Mira Shah",status:"pending",consent:"I agree to sign."}:{ok:true},headers:{"access-control-allow-origin":"*"}});
    });
    await page.goto("/sign-contract/"+token);
    await expect(page.getByText("Deliver six units by Friday.")).toBeVisible();
    await page.getByLabel("Full name").fill("Mira Shah");
    await page.getByRole("combobox",{name:"Signature method"}).selectOption(method);
    if(method==="draw"){
      const box=await page.getByLabel("Draw signature here").boundingBox();
      await page.mouse.move(box.x+10,box.y+20); await page.mouse.down(); await page.mouse.move(box.x+120,box.y+60,{steps:8}); await page.mouse.up();
    }
    await page.getByRole("checkbox").check();
    await page.getByRole("button",{name:"Sign contract",exact:true}).click();
    await expect(page.getByRole("heading",{name:"Signed copy saved"})).toBeVisible();
    expect(signed.name).toBe("Mira Shah");expect(signed.consent).toBe(true);
    if(method==="draw") expect(signed.strokes[0].length).toBeGreaterThan(1);
    else expect(signed.strokes).toBeNull();
  });
}
