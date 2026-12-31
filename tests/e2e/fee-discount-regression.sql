-- All financial fixture changes roll back inside the test block.
DO $$
DECLARE s public.students%ROWTYPE; before_paid numeric; before_count int; before_adj int; before_dates jsonb; baseline numeric; actual numeric; old_pending numeric; test_id uuid;
BEGIN
 SELECT * INTO s FROM public.students WHERE admission_no='SYNTHETIC-DISCOUNT-01' AND full_name='Regression Student';
 IF NOT FOUND OR s.discount<>0 OR s.scholarship_percent<>0 THEN RAISE EXCEPTION 'Expected synthetic fixture with zero saved discount'; END IF;
 SELECT sum(amount_paid),sum(amount),count(*),jsonb_agg(jsonb_build_array(id,due_date,receipt_no,amount_paid) ORDER BY id) INTO before_paid,baseline,before_count,before_dates FROM public.fees WHERE student_id=s.id;
 SELECT count(*) INTO before_adj FROM public.fee_adjustments WHERE student_id=s.id;
 IF baseline<>46000 OR before_paid<>31000 THEN RAISE EXCEPTION 'Unexpected baseline'; END IF;
 BEGIN
  UPDATE public.students SET discount=5000 WHERE id=s.id;
  SELECT sum(amount) INTO actual FROM public.fees WHERE student_id=s.id AND status NOT IN ('cancelled','waived');
  IF actual<>41000 OR NOT EXISTS(SELECT 1 FROM public.fees WHERE student_id=s.id AND installment_no=3 AND amount=10000 AND status='pending') THEN RAISE EXCEPTION 'Protected schedule discount failed'; END IF;
  IF before_dates IS DISTINCT FROM (SELECT jsonb_agg(jsonb_build_array(id,due_date,receipt_no,amount_paid) ORDER BY id) FROM public.fees WHERE student_id=s.id) THEN RAISE EXCEPTION 'Receipt/date changed'; END IF;
  UPDATE public.students SET discount=5000 WHERE id=s.id;
  IF (SELECT count(*) FROM public.fee_adjustments WHERE student_id=s.id)<>before_adj+1 THEN RAISE EXCEPTION 'Duplicate discount adjustment'; END IF;
  UPDATE public.students SET scholarship_percent=10 WHERE id=s.id;
  IF (SELECT sum(amount) FROM public.fees WHERE student_id=s.id)<>36400 THEN RAISE EXCEPTION 'Scholarship plus discount failed'; END IF;
  BEGIN
   UPDATE public.students SET discount=16000 WHERE id=s.id;
   RAISE EXCEPTION 'Over-discount accepted';
  EXCEPTION WHEN OTHERS THEN
   IF SQLERRM NOT LIKE 'This discount exceeds the unpaid batch fee balance%' THEN RAISE; END IF;
  END;
  UPDATE public.students SET discount=0,scholarship_percent=0 WHERE id=s.id;
  IF (SELECT sum(amount) FROM public.fees WHERE student_id=s.id)<>46000 THEN RAISE EXCEPTION 'Discount reversal failed'; END IF;
  UPDATE public.students SET discount=15000 WHERE id=s.id;
  IF NOT EXISTS(SELECT 1 FROM public.fees WHERE student_id=s.id AND installment_no=3 AND amount=0 AND status='paid') THEN RAISE EXCEPTION 'Exact remaining discount failed'; END IF;
  UPDATE public.students SET discount=14000 WHERE id=s.id;
  IF (SELECT sum(amount) FROM public.fees WHERE student_id=s.id)<>32000 THEN RAISE EXCEPTION 'New balance after closing schedule failed'; END IF;
  RAISE EXCEPTION SQLSTATE 'ZX001' USING MESSAGE='rollback fixture';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
 END;
 IF (SELECT discount FROM public.students WHERE id=s.id)<>0 OR (SELECT sum(amount) FROM public.fees WHERE student_id=s.id)<>baseline OR (SELECT count(*) FROM public.fee_adjustments WHERE student_id=s.id)<>before_adj THEN RAISE EXCEPTION 'Rollback failed'; END IF;
 -- Fresh enrollment checks: scholarship, flat discount, full waiver, zero-net reopening.
 BEGIN
  INSERT INTO public.students(full_name,admission_no,institute_id,batch_id,scholarship_percent,discount)
   VALUES('Fee regression fixture','REG-'||substr(gen_random_uuid()::text,1,8),s.institute_id,s.batch_id,0,0) RETURNING id INTO test_id;
  SELECT sum(amount) INTO baseline FROM public.fees WHERE student_id=test_id;
  UPDATE public.students SET scholarship_percent=10,discount=1000 WHERE id=test_id;
  IF (SELECT sum(amount) FROM public.fees WHERE student_id=test_id)<>baseline*0.9-1000 THEN RAISE EXCEPTION 'Unprotected schedule adjustment failed'; END IF;
  UPDATE public.students SET scholarship_percent=100,discount=0 WHERE id=test_id;
  IF (SELECT sum(amount) FROM public.fees WHERE student_id=test_id)<>0 THEN RAISE EXCEPTION 'Full scholarship failed'; END IF;
  UPDATE public.students SET scholarship_percent=0 WHERE id=test_id;
  IF (SELECT sum(amount) FROM public.fees WHERE student_id=test_id)<>baseline THEN RAISE EXCEPTION 'Zero-net reopening failed'; END IF;
  RAISE EXCEPTION SQLSTATE 'ZX001' USING MESSAGE='rollback fixture';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
 END;
END $$;
