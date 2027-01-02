-- Group existing effects by name. IDs differ between catalogs. Leave other
-- memberships and any manually edited category description intact.
WITH counters AS (
    SELECT "id" FROM "Ability"
    WHERE "name" IN (
        'Ignore Unblockable', 'Steadfast', 'Remove Unblockable',
        'Destroy', 'Fear', 'Unblockable Ability Accuracy Reduction'
    )
), added AS (
    INSERT INTO "AbilityCategory" ("name", "description")
    SELECT 'Unblockable Counters',
           'Block Unblockable attacks, remove the effect or prevent it from activating. Some counters only work against Special Attacks or Buffs.'
    WHERE EXISTS (SELECT 1 FROM counters)
      AND NOT EXISTS (SELECT 1 FROM "AbilityCategory" WHERE "name" = 'Unblockable Counters')
    ON CONFLICT ("name") DO NOTHING
    RETURNING "id"
), category AS (
    SELECT "id" FROM added
    UNION ALL
    SELECT "id" FROM "AbilityCategory" WHERE "name" = 'Unblockable Counters'
)
INSERT INTO "_AbilityToAbilityCategory" ("A", "B")
SELECT counters."id", category."id" FROM counters CROSS JOIN category
ON CONFLICT ("A", "B") DO NOTHING;
