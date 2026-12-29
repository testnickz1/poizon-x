-- Existing installations. Keep paid period snapshots and all prior orders intact.
update public.px_plans set low = 3000, px_author = null
where code = 'LITE' and low = 10000;
