-- Companions per guest from the CRM import (client update 2026-12-10).
-- NULL = the event's companions_max applies. The event value stays the upper limit.
ALTER TABLE guests ADD COLUMN companions_max smallint CHECK (companions_max BETWEEN 0 AND 3);
