-- Associate Directory Red/Green columns: Green = joined with a REGISTRATION e-PIN worth >= 1100,
-- Red = everything else (0-value pin, cheaper pin, or no pin). An admin can move Red -> Green.
ALTER TABLE associate ADD COLUMN green BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE associate a SET green = TRUE
WHERE EXISTS (
    SELECT 1 FROM epin e
    WHERE e.redeemed_to = a.id
      AND e.redemption_type = 'ACTIVATION'
      AND e.pin_value >= 1100
);
