-- Supply missing counter definitions without replacing editorial or game text.
UPDATE "Ability" AS ability
SET "description" = reviewed.description
FROM (VALUES
    ('Ignore Unblockable', 'Allows a champion to block certain Unblockable attacks or prevent the opponent from gaining Unblockable. Some champions can only block Special Attacks this way.'),
    ('Remove Unblockable', 'Clears an active Unblockable effect from the opponent when the listed ability triggers. The opponent can gain Unblockable again.'),
    ('Untouchable Disable', 'Prevents the opponent from becoming Untouchable. Attacks can still Miss for other reasons.')
) AS reviewed(name, description)
WHERE ability."name" = reviewed.name
  AND NULLIF(BTRIM(ability."description"), '') IS NULL
  AND ability."gameGlossaryTermId" IS NULL;
