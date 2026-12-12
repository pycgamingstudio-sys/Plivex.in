-- Replace the unreachable CBIC homepage with its official GST portal.
UPDATE global.tax_source_watchlist
SET source_url = 'https://cbic-gst.gov.in/'
WHERE source_key = 'IN-CBIC-TAX-INFO'
  AND source_url <> 'https://cbic-gst.gov.in/';
