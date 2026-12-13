import { isValidIsoDate } from "./date-validation.ts";

Deno.test("shared ISO date validator accepts real calendar dates", () => {
  for (const value of ["2024-02-29", "2026-11-30", "2000-02-29", "0001-01-01"]) {
    if (!isValidIsoDate(value)) throw new Error(`Expected valid date: ${value}`);
  }
});

Deno.test("shared ISO date validator rejects malformed and impossible dates", () => {
  for (const value of ["2025-02-29", "1900-02-29", "2026-04-31", "2026-13-01", "2026-1-01", "", null, 20261130]) {
    if (isValidIsoDate(value)) throw new Error(`Expected invalid date: ${String(value)}`);
  }
});
