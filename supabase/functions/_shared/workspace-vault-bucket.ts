export async function ensureVaultBucket(admin: any) {
  const bucket = "plivex-workspace-vault";
  const { data, error } = await admin.storage.listBuckets();
  if (error) throw new Error("STORAGE_UNAVAILABLE");
  const existing = (data || []).find((item: any) => item.name === bucket);
  if (existing) {
    if (existing.public !== false) throw new Error("PRIVATE_VAULT_BUCKET_REQUIRED");
    return bucket;
  }
  const { error: createError } = await admin.storage.createBucket(bucket, {
    public: false,
    fileSizeLimit: 10 * 1024 * 1024,
    allowedMimeTypes: ["application/pdf","image/jpeg","image/png","image/webp","text/csv"],
  });
  if (createError) {
    if (!String(createError.message || "").toLowerCase().includes("already exists")) throw new Error("VAULT_BUCKET_CREATE_FAILED");
    const { data: verifiedBuckets, error: verifyError } = await admin.storage.listBuckets();
    if (verifyError) throw new Error("STORAGE_UNAVAILABLE");
    const racedBucket = (verifiedBuckets || []).find((item: any) => item.name === bucket);
    if (!racedBucket || racedBucket.public !== false) throw new Error("PRIVATE_VAULT_BUCKET_REQUIRED");
  }
  return bucket;
}
