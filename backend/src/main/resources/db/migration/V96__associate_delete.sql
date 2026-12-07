-- Admin can permanently delete an associate with no business and no downline
-- (AssociateDeletionService). Their e-Pin history rows stay with the actor cleared, and the pin
-- they joined with goes back to its holder with a RETURNED event.
ALTER TABLE epin_event ALTER COLUMN actor_id DROP NOT NULL;

ALTER TABLE epin_event DROP CONSTRAINT chk_epin_event_type;
ALTER TABLE epin_event ADD CONSTRAINT chk_epin_event_type CHECK (event_type IN
    ('GENERATED','ALLOCATED','TRANSFERRED','REDEEMED','BLOCKED','UNBLOCKED','RETURNED'));
