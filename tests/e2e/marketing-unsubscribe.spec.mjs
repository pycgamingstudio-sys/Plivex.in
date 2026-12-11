import {test,expect} from "@playwright/test";
test("unsubscribe requires a customer click and can recover after failure",async({page})=>{
 let submits=0;
 await page.route("https://plivex-fixture.invalid/**",async route=>{
   const headers={"access-control-allow-origin":"*","access-control-allow-methods":"POST,GET,OPTIONS","access-control-allow-headers":"*"};
   if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
   if(!route.request().url().endsWith("workspace-platform"))return route.fulfill({json:[],headers});
   expect(route.request().postDataJSON().action).toBe("marketing.unsubscribe");submits++;return route.fulfill({json:{ok:submits>1},headers});
 });
 await page.goto("/unsubscribe/"+"a".repeat(64));await expect(page.getByRole("heading",{name:"Unsubscribe from marketing"})).toBeVisible();expect(submits).toBe(0);
 await page.getByRole("button",{name:"Unsubscribe",exact:true}).click();await expect(page.getByRole("alert")).toBeVisible();
 await page.getByRole("button",{name:"Unsubscribe",exact:true}).click();await expect(page.getByRole("status")).toHaveText(/saved/);
});
