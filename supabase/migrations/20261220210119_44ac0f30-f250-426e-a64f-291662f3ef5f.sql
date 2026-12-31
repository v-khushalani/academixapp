CREATE OR REPLACE FUNCTION public.publish_timetable()
RETURNS integer LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $function$
  SELECT public.publish_timetable((now() AT TIME ZONE 'Asia/Kolkata')::date);
$function$;
REVOKE EXECUTE ON FUNCTION public.publish_timetable() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.publish_timetable() TO authenticated;

DROP POLICY IF EXISTS tpd_member_read ON public.timetable_publish_days;
DROP POLICY IF EXISTS tpd_superadmin ON public.timetable_publish_days;
CREATE POLICY tpd_read ON public.timetable_publish_days FOR SELECT TO authenticated
  USING (public.is_superadmin() OR institute_id IN (SELECT public.my_institute_ids()));
