export function novaWhatsAppConfig() {
  return {
    enabled: Deno.env.get("NOVA_WHATSAPP_ENABLED") === "true",
    accessToken: Deno.env.get("WHATSAPP_ACCESS_TOKEN"),
    phoneId: Deno.env.get("WHATSAPP_PHONE_NUMBER_ID"),
    accountIds: [Deno.env.get("WHATSAPP_BUSINESS_ACCOUNT_ID"), Deno.env.get("WHATSAPP_MESSAGING_ACCOUNT_ID")].filter(Boolean),
    secret: Deno.env.get("WHATSAPP_APP_SECRET"),
    graph: "https://graph.facebook.com/" + (/^v[0-9]+\.0$/.test(Deno.env.get("WHATSAPP_GRAPH_VERSION") || "") ? Deno.env.get("WHATSAPP_GRAPH_VERSION") : "v22.0"),
  };
}
