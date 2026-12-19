export function validGstin(s) {
  if (
    !/^(?:0[1-9]|[12]\d|3[0-8]|97)[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z][1-9A-Z]Z[A-Z0-9]$/
      .test(s)
  ) return false;
  const sum = [...s.slice(0, 14)].reduce((n, ch, i) => {
    const p = parseInt(ch, 36) * (1 + i % 2);
    return n + Math.floor(p / 36) + p % 36;
  }, 0);
  return (sum + parseInt(s[14], 36)) % 36 === 0;
}
