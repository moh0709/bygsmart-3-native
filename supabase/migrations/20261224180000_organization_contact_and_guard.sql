-- Firmaoplysninger: who the customer contacts, and a guard on the paid columns.
ALTER TABLE public.organizations
  ADD COLUMN contact_name  text CHECK (char_length(contact_name) <= 120),
  ADD COLUMN contact_phone text CHECK (char_length(contact_phone) <= 40),
  ADD COLUMN contact_email text CHECK (char_length(contact_email) <= 200);

-- organizations_update lets an owner or admin update the whole row. These columns are
-- BygSmart's: they decide access to paid modules and storage. They are put back silently,
-- as on profiles, because sync sends whole rows and a stale value must not block a save.
CREATE FUNCTION public.protect_organization_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.grandfathered           := OLD.grandfathered;
    NEW.storage_allowance_gb    := OLD.storage_allowance_gb;
    NEW.storage_subscription_id := OLD.storage_subscription_id;
    NEW.created_by              := OLD.created_by;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER organizations_protect_columns
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.protect_organization_columns();
