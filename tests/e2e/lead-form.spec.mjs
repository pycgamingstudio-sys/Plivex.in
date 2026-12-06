import {test,expect} from "@playwright/test";
test("public lead capture retries with the same enquiry ID",async({page})=>{
 const attempts=[];
 await page.route("https://plivex-fixture.invalid/**",async route=>{
   const headers={"access-control-allow-origin":"*","access-control-allow-methods":"POST,GET,OPTIONS","access-control-allow-headers":"*"};
   if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
   if(!route.request().url().endsWith("main_workspace_capture_lead"))return route.fulfill({json:[],headers});
   attempts.push(route.request().postDataJSON());return route.fulfill({json:attempts.length>1,headers});
 });
 await page.goto("/lead-form/aaaaaaaa-0000-4000-8000-000000000001");
 await page.getByLabel("Your name").fill("Mira");await page.getByLabel("Email",{exact:true}).fill("mira@example.test");
 await page.getByRole("button",{name:"Send enquiry"}).click();await expect(page.getByRole("alert")).toBeVisible();
 await page.getByRole("button",{name:"Send enquiry"}).click();await expect(page.getByText(/received your enquiry/)).toBeVisible();
 expect(attempts[1].p_id).toBe(attempts[0].p_id);
});
