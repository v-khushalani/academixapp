ALTER TABLE public.timetable_slots ADD COLUMN IF NOT EXISTS date date;
ALTER TABLE public.timetable_published ADD COLUMN IF NOT EXISTS date date;

-- File existing weekly rows under the last real date they were used.
WITH anchor AS (
  SELECT i.id,
         (COALESCE(i.timetable_published_at,
                   (SELECT max(p.published_at) FROM public.timetable_published p WHERE p.institute_id = i.id),
                   now()) AT TIME ZONE 'Asia/Kolkata')::date AS a
  FROM public.institutes i
)
UPDATE public.timetable_slots s
   SET date = a.a - ((EXTRACT(dow FROM a.a)::int - s.day_of_week + 7) % 7)
  FROM anchor a
 WHERE a.id = s.institute_id AND s.date IS NULL;

WITH anchor AS (
  SELECT i.id,
         (COALESCE(i.timetable_published_at,
                   (SELECT max(p.published_at) FROM public.timetable_published p WHERE p.institute_id = i.id),
                   now()) AT TIME ZONE 'Asia/Kolkata')::date AS a
  FROM public.institutes i
)
UPDATE public.timetable_published s
   SET date = a.a - ((EXTRACT(dow FROM a.a)::int - s.day_of_week + 7) % 7)
  FROM anchor a
 WHERE a.id = s.institute_id AND s.date IS NULL;

ALTER TABLE public.timetable_slots ALTER COLUMN date SET NOT NULL;
ALTER TABLE public.timetable_published ALTER COLUMN date SET NOT NULL;
ALTER TABLE public.timetable_slots ALTER COLUMN day_of_week SET DEFAULT 0;

-- The weekday always follows the date. Older app versions that send only a weekday get its next date.
CREATE OR REPLACE FUNCTION public.timetable_slot_sync_date()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF NEW.date IS NULL THEN
    NEW.date := _today + ((COALESCE(NEW.day_of_week, 0) - EXTRACT(dow FROM _today)::int + 7) % 7);
  END IF;
  NEW.day_of_week := EXTRACT(dow FROM NEW.date)::smallint;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.timetable_slot_sync_date() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS timetable_slots_sync_date ON public.timetable_slots;
CREATE TRIGGER timetable_slots_sync_date
BEFORE INSERT OR UPDATE OF date, day_of_week ON public.timetable_slots
FOR EACH ROW EXECUTE FUNCTION public.timetable_slot_sync_date();

CREATE INDEX IF NOT EXISTS timetable_slots_inst_date_idx ON public.timetable_slots (institute_id, date);
CREATE INDEX IF NOT EXISTS timetable_published_inst_date_idx ON public.timetable_published (institute_id, date);
CREATE INDEX IF NOT EXISTS timetable_published_batch_date_idx ON public.timetable_published (batch_id, date);
CREATE INDEX IF NOT EXISTS timetable_published_faculty_date_idx ON public.timetable_published (faculty_id, date);

-- Which dates have been published (an empty published date means "Batch off").
CREATE TABLE IF NOT EXISTS public.timetable_publish_days (
  institute_id uuid NOT NULL REFERENCES public.institutes(id) ON DELETE CASCADE,
  date date NOT NULL,
  class_count integer NOT NULL DEFAULT 0,
  published_by uuid,
  published_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (institute_id, date)
);
GRANT SELECT ON public.timetable_publish_days TO authenticated;
GRANT ALL ON public.timetable_publish_days TO service_role;
ALTER TABLE public.timetable_publish_days ENABLE ROW LEVEL SECURITY;
CREATE POLICY tpd_member_read ON public.timetable_publish_days FOR SELECT TO authenticated
  USING (institute_id IN (SELECT public.my_institute_ids()));
CREATE POLICY tpd_superadmin ON public.timetable_publish_days FOR SELECT TO authenticated
  USING (public.is_superadmin());

INSERT INTO public.timetable_publish_days (institute_id, date, class_count, published_at)
SELECT institute_id, date, count(*), max(published_at)
  FROM public.timetable_published
 GROUP BY institute_id, date
ON CONFLICT (institute_id, date) DO NOTHING;

-- Publish one date only; every other date stays as it is.
CREATE OR REPLACE FUNCTION public.publish_timetable(_date date)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _inst uuid := public.current_institute_id(); _n integer;
BEGIN
  IF _date IS NULL THEN RAISE EXCEPTION 'Pick a date to publish'; END IF;
  IF _inst IS NULL OR NOT public.role_in_institute(_inst, ARRAY['owner','admin','receptionist','counsellor']::app_role[]) THEN
    RAISE EXCEPTION 'Not allowed';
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

-- Older app versions call Publish without a date: publish today only.
CREATE OR REPLACE FUNCTION public.publish_timetable()
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT public.publish_timetable((now() AT TIME ZONE 'Asia/Kolkata')::date);
$function$;
REVOKE EXECUTE ON FUNCTION public.publish_timetable() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.publish_timetable() TO authenticated;

-- Published dates a student or parent may see.
CREATE OR REPLACE FUNCTION public.student_timetable_days(_student_id uuid, _from date, _to date)
RETURNS TABLE(date date, published_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT d.date, d.published_at
    FROM public.students s
    JOIN public.timetable_publish_days d ON d.institute_id = s.institute_id
   WHERE s.id = _student_id AND public.is_my_student(_student_id)
     AND d.date BETWEEN _from AND _to
   ORDER BY d.date
$$;
REVOKE EXECUTE ON FUNCTION public.student_timetable_days(uuid, date, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.student_timetable_days(uuid, date, date) TO authenticated;

-- Teacher batch access follows recent classes, not the whole history.
CREATE OR REPLACE FUNCTION public.my_faculty_batch_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT DISTINCT b.id
  FROM public.batches b
  WHERE b.faculty_id = auth.uid()
     OR b.faculty_id IN (SELECT f.id FROM public.faculty f WHERE f.user_id = auth.uid())
     OR b.id IN (
        SELECT ts.batch_id FROM public.timetable_slots ts
        WHERE ts.batch_id IS NOT NULL
          AND ts.date >= (now() AT TIME ZONE 'Asia/Kolkata')::date - 60
          AND ts.faculty_id IN (SELECT f2.id FROM public.faculty f2 WHERE f2.user_id = auth.uid())
     );
$function$;
