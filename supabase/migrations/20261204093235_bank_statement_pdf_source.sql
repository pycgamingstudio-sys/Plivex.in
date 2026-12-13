-- Retain an original text PDF in the same private, workspace-scoped bucket as CSV sources.
begin;

update storage.buckets
set allowed_mime_types=array_append(allowed_mime_types,'application/pdf')
where id='bank-statements'
  and not public
  and not ('application/pdf'=any(allowed_mime_types));

commit;
