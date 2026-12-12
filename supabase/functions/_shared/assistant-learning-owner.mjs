export function assertNovaLearningOwner(ctx, configuredOwnerId) {
  if (!configuredOwnerId || ctx?.user?.id !== configuredOwnerId || ctx?.role !== "admin") {
    throw new Error("ACCESS_DENIED");
  }
}
