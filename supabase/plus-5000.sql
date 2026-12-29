-- Existing installations. Keep paid period snapshots and all prior orders intact.
update public.px_plans set low = 5000, px_author = null
where code = 'PLUS' and low = 10000;
