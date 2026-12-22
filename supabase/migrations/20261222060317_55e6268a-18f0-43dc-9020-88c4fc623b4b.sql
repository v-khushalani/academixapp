-- Past timetable dates are history: staff cannot add, edit or remove classes on them.
CREATE OR REPLACE FUNCTION public.timetable_slot_lock_past()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  -- Only direct edits by a signed-in user are checked; cascades and maintenance pass through.
  IF auth.uid() IS NULL OR pg_trigger_depth() > 1 THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.date < _today THEN
    RAISE EXCEPTION 'This date is locked. Past timetables cannot be changed.';
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.date IS NOT NULL AND NEW.date < _today THEN
    RAISE EXCEPTION 'This date is locked. Past timetables cannot be changed.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
REVOKE EXECUTE ON FUNCTION public.timetable_slot_lock_past() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS timetable_slots_lock_past ON public.timetable_slots;
CREATE TRIGGER timetable_slots_lock_past
BEFORE INSERT OR UPDATE OR DELETE ON public.timetable_slots
FOR EACH ROW EXECUTE FUNCTION public.timetable_slot_lock_past();

-- Publishing is per date and never rewrites a past date.
CREATE OR REPLACE FUNCTION public.publish_timetable(_date date)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _inst uuid := public.current_institute_id(); _n integer;
BEGIN
  IF _date IS NULL THEN RAISE EXCEPTION 'Pick a date to publish'; END IF;
  IF _inst IS NULL OR NOT public.role_in_institute(_inst, ARRAY['owner','admin','receptionist','counsellor']::app_role[]) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF _date < (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
    RAISE EXCEPTION 'This date is locked. Past timetables cannot be changed.';
  END IF;
  DELETE FROM public.timetable_published
   WHERE institute_id = _inst
     AND (date = _date OR id IN (SELECT s.id FROM public.timetable_slots s WHERE s.institute_id = _inst AND s.date = _date));
  INSERT INTO public.timetable_published (id, institute_id, batch_id, faculty_id, room_id, subject, room, day_of_week, start_time, end_time, kind, date)
  SELECT id, institute_id, batch_id, faculty_id, room_id, subject, room, day_of_week, start_time, end_time, kind, date
    FROM public.timetable_slots WHERE institute_id = _inst AND date = _date;
  GET DIAGNOSTICS _n = ROW_COUNT;
  INSERT INTO public.timetable_publish_days (institute_id, date, class_count, published_by, published_at)
  VALUES (_inst, _date, _n, auth.uid(), now())
  ON CONFLICT (institute_id, date) DO UPDATE
    SET class_count = EXCLUDED.class_count, published_by = EXCLUDED.published_by, published_at = now();
  UPDATE public.timetable_changes SET published_at = now()
   WHERE institute_id = _inst AND date = _date AND published_at IS NULL;
  IF _date = (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
    UPDATE public.institutes SET timetable_published_at = now() WHERE id = _inst;
  END IF;
  INSERT INTO public.notifications (institute_id, kind, title, body, link, created_by)
  VALUES (_inst, 'timetable', 'Timetable updated',
          'The timetable for ' || to_char(_date, 'FMDD FMMonth YYYY') || ' has been published. Please check your classes.',
          '/portal/timetable', auth.uid());
  RETURN _n;
END $function$;
REVOKE EXECUTE ON FUNCTION public.publish_timetable(date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.publish_timetable(date) TO authenticated;