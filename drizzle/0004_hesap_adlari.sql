-- Kişiye gerçek ad verilmeden önce açılan hesaplar ("Eşim · Midas", "Ben · …") kişinin kısa adını alır.
-- Yalnız tek sahipli hesaplar; kişinin kısa adı hâlâ "Eşim"/"Ben" ise dokunulmaz.
UPDATE `accounts`
SET `name` = (
    SELECT o.`short` FROM `account_owners` ao JOIN `owners` o ON o.`id` = ao.`owner_id`
    WHERE ao.`account_id` = `accounts`.`id` LIMIT 1
  ) || substr(`name`, instr(`name`, ' · '))
WHERE (`name` LIKE 'Eşim · %' OR `name` LIKE 'Ben · %')
  AND (SELECT count(DISTINCT `owner_id`) FROM `account_owners` WHERE `account_id` = `accounts`.`id`) = 1
  AND (
    SELECT o.`short` FROM `account_owners` ao JOIN `owners` o ON o.`id` = ao.`owner_id`
    WHERE ao.`account_id` = `accounts`.`id` LIMIT 1
  ) NOT IN ('Eşim', 'Ben');
