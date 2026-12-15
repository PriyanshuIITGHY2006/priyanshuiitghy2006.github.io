-- Pin analytics_tz() to an empty search_path (Supabase advisor 0011).
alter function public.analytics_tz() set search_path = '';
