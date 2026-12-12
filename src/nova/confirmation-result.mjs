export function normalizeNovaConfirmationResult(result) {
  const verified = result?.ok === true && result?.verified === true;
  return {
    ok: verified,
    text: String(result?.reply || result?.message || result?.text || result?.error
      || (result?.ok === true
        ? "Plivex could not verify the saved record. Check the relevant workspace module before retrying."
        : "Plivex did not return a verified result.")),
  };
}
