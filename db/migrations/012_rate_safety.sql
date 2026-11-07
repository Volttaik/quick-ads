-- Rate-safety controls shared by the website gate and the WhatsApp service.
--
-- Per-recipient daily/weekly caps alone still allow a large campaign to send
-- hundreds of messages in one burst, which is the main WhatsApp ban risk. The
-- global ceilings below apply across every campaign and package tier, and are
-- persisted so a restart cannot reset them.

ALTER TABLE whatsapp_settings ADD COLUMN min_spacing_hours INTEGER NOT NULL DEFAULT 48
  CHECK (min_spacing_hours BETWEEN 1 AND 168);
ALTER TABLE whatsapp_settings ADD COLUMN hourly_send_limit INTEGER NOT NULL DEFAULT 40
  CHECK (hourly_send_limit BETWEEN 5 AND 300);
ALTER TABLE whatsapp_settings ADD COLUMN daily_send_limit INTEGER NOT NULL DEFAULT 600
  CHECK (daily_send_limit BETWEEN 50 AND 2000);
