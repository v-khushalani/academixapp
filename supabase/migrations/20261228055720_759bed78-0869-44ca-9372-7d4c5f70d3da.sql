CREATE OR REPLACE FUNCTION public.auto_assign_batch_fee()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE gross numeric; old_net numeric; new_net numeric; delta numeric; remaining numeric; pending numeric;
 r record; cut numeric; new_amount numeric; new_id uuid; maxno integer; lastdue date;
BEGIN
 IF NEW.discount < 0 OR NEW.discount::text IN ('NaN','Infinity','-Infinity') OR NEW.scholarship_percent < 0 OR NEW.scholarship_percent > 100 OR NEW.scholarship_percent::text IN ('NaN','Infinity','-Infinity') THEN
  RAISE EXCEPTION 'Discount must be zero or more and scholarship must be between 0 and 100';
 END IF;
 IF TG_OP = 'INSERT' THEN PERFORM public.sync_student_batch_fee(NEW.id); RETURN NEW; END IF;
 IF NEW.discount IS NOT DISTINCT FROM OLD.discount AND NEW.scholarship_percent IS NOT DISTINCT FROM OLD.scholarship_percent THEN
  IF NEW.batch_id IS DISTINCT FROM OLD.batch_id OR NEW.admission_date IS DISTINCT FROM OLD.admission_date THEN PERFORM public.sync_student_batch_fee(NEW.id); END IF;
  RETURN NEW;
 END IF;
 IF auth.uid() IS NOT NULL AND NOT public.is_superadmin() AND
 (NEW.institute_id IS DISTINCT FROM public.current_institute_id() OR NOT public.role_in_institute(NEW.institute_id, ARRAY['owner','admin','accountant','receptionist']::public.app_role[])) THEN
  RAISE EXCEPTION 'Only fee collection staff in the active institute can change discounts';
 END IF;
 IF NEW.status IN ('dropped','inactive') THEN RAISE EXCEPTION 'Re-admit this student before changing the fee discount'; END IF;
 PERFORM 1 FROM public.fees WHERE student_id=NEW.id AND institute_id=NEW.institute_id ORDER BY id FOR UPDATE;
 IF NOT EXISTS (SELECT 1 FROM public.fees WHERE student_id=NEW.id AND institute_id=NEW.institute_id AND batch_id IS NOT NULL)
 OR ((NEW.batch_id IS DISTINCT FROM OLD.batch_id OR NEW.admission_date IS DISTINCT FROM OLD.admission_date)
 AND NOT EXISTS(SELECT 1 FROM public.fees WHERE student_id=NEW.id AND institute_id=NEW.institute_id AND schedule_protected)) THEN
  PERFORM public.sync_student_batch_fee(NEW.id); RETURN NEW;
 END IF;
 SELECT COALESCE(sum(b.default_fee),0) INTO gross FROM public.batches b
 WHERE b.institute_id=NEW.institute_id AND b.id IN (SELECT public.student_batch_ids(NEW.id));
 old_net := round(GREATEST(0,gross - gross*OLD.scholarship_percent/100 - OLD.discount),2);
 new_net := round(GREATEST(0,gross - gross*NEW.scholarship_percent/100 - NEW.discount),2);
 delta := old_net-new_net;
 IF delta=0 THEN RETURN NEW; END IF;
 SELECT COALESCE(sum(GREATEST(0,amount-amount_paid)),0) INTO pending FROM public.fees
 WHERE student_id=NEW.id AND institute_id=NEW.institute_id AND batch_id IS NOT NULL AND status NOT IN ('paid','cancelled','waived');
 IF delta > pending THEN RAISE EXCEPTION 'This discount exceeds the unpaid batch fee balance. Paid receipts cannot be reduced; review a refund separately.'; END IF;
 remaining := delta;
 IF delta > 0 THEN
  FOR r IN SELECT * FROM public.fees WHERE student_id=NEW.id AND institute_id=NEW.institute_id AND batch_id IS NOT NULL
    AND status NOT IN ('paid','cancelled','waived') AND amount>amount_paid ORDER BY due_date DESC NULLS LAST, installment_no DESC, id LOOP
   cut:=LEAST(remaining,r.amount-r.amount_paid); EXIT WHEN cut<=0;
   new_amount:=r.amount-cut;
   UPDATE public.fees SET amount=new_amount, status=CASE WHEN new_amount=amount_paid THEN 'paid'::public.fee_status WHEN amount_paid>0 THEN 'partial'::public.fee_status ELSE status END WHERE id=r.id;
   INSERT INTO public.fee_adjustments(institute_id,fee_id,student_id,kind,amount,reason,created_by)
    VALUES(NEW.institute_id,r.id,NEW.id,'revision',cut,'Student discount/scholarship updated',auth.uid());
   remaining:=remaining-cut;
  END LOOP;
 ELSE
  SELECT * INTO r FROM public.fees WHERE student_id=NEW.id AND institute_id=NEW.institute_id AND batch_id IS NOT NULL
    AND status NOT IN ('paid','cancelled','waived') ORDER BY due_date DESC NULLS LAST, installment_no DESC, id LIMIT 1;
  IF FOUND THEN
   UPDATE public.fees SET amount=amount-delta WHERE id=r.id;
   new_id:=r.id;
  ELSE
   SELECT COALESCE(max(installment_no),0),max(due_date) INTO maxno,lastdue FROM public.fees WHERE student_id=NEW.id AND institute_id=NEW.institute_id;
   INSERT INTO public.fees(student_id,institute_id,batch_id,amount,amount_paid,status,due_date,description,installment_no,installment_of,schedule_protected)
    VALUES(NEW.id,NEW.institute_id,COALESCE(NEW.batch_id,(SELECT b.id FROM public.batches b WHERE b.institute_id=NEW.institute_id AND b.id IN (SELECT public.student_batch_ids(NEW.id)) ORDER BY b.id LIMIT 1)),
    -delta,0,'pending',GREATEST(COALESCE(lastdue,(now() AT TIME ZONE 'Asia/Kolkata')::date),(now() AT TIME ZONE 'Asia/Kolkata')::date)+30,
    'Balance after discount revision',maxno+1,maxno+1,true) RETURNING id INTO new_id;
   UPDATE public.fees SET installment_of=GREATEST(installment_of,maxno+1) WHERE student_id=NEW.id AND institute_id=NEW.institute_id;
  END IF;
  INSERT INTO public.fee_adjustments(institute_id,fee_id,student_id,kind,amount,reason,created_by)
   VALUES(NEW.institute_id,new_id,NEW.id,'revision',delta,'Student discount/scholarship updated',auth.uid());
 END IF;
 RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.auto_assign_batch_fee() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.auto_assign_batch_fee() TO service_role;