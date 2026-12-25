ALTER TABLE `cash_movements` ADD `linked_tx_id` integer;
--> statement-breakpoint
-- Eski kayıtlar: "… alımı için eksik nakit" yatırmaları kendi alımlarına bağlanır. İkisi aynı anda
-- yazıldığı için oluşturulma zamanları da tutmalı (başka bir alıma yanlışlıkla bağlanmasın).
UPDATE `cash_movements`
SET `linked_tx_id` = (
  SELECT t.`id` FROM `transactions` t
  WHERE t.`account_id` = `cash_movements`.`account_id`
    AND t.`date` = `cash_movements`.`date`
    AND t.`type` = 'BUY'
    AND `cash_movements`.`note` = t.`ticker` || ' alımı için eksik nakit'
    AND abs(julianday(t.`created_at`) - julianday(`cash_movements`.`created_at`)) * 86400 < 1
  ORDER BY abs(julianday(t.`created_at`) - julianday(`cash_movements`.`created_at`)), t.`id`
  LIMIT 1
)
WHERE `type` = 'DEPOSIT' AND `note` LIKE '% alımı için eksik nakit';
--> statement-breakpoint
-- BES katkıları: nakit bacağı ile birim alımı (aynı gün, aynı not, aynı tutar; eş satırlar sırayla eşleşir).
UPDATE `cash_movements`
SET `linked_tx_id` = m.`tx_id`
FROM (
  SELECT c.`id` AS `cash_id`, t.`id` AS `tx_id`
  FROM (
    SELECT cm.`id`, cm.`account_id`, cm.`date`, cm.`note`, CASE cm.`type` WHEN 'DEPOSIT' THEN 'K' ELSE 'D' END AS `part`,
      round(CAST(cm.`amount` AS REAL), 2) AS `amt`,
      row_number() OVER (PARTITION BY cm.`account_id`, cm.`date`, cm.`note`, cm.`type`, round(CAST(cm.`amount` AS REAL), 2) ORDER BY cm.`id`) AS `n`
    FROM `cash_movements` cm JOIN `accounts` a ON a.`id` = cm.`account_id` AND a.`kind` = 'BES'
    WHERE cm.`type` IN ('DEPOSIT', 'INTEREST')
  ) c
  JOIN (
    SELECT tx.`id`, tx.`account_id`, tx.`date`, tx.`note`, substr(tx.`ticker`, -1) AS `part`,
      round(CAST(tx.`qty` AS REAL) * CAST(tx.`price` AS REAL), 2) AS `amt`,
      row_number() OVER (PARTITION BY tx.`account_id`, tx.`date`, tx.`note`, tx.`ticker`, round(CAST(tx.`qty` AS REAL) * CAST(tx.`price` AS REAL), 2) ORDER BY tx.`id`) AS `n`
    FROM `transactions` tx
    WHERE tx.`type` = 'BUY' AND tx.`ticker` LIKE 'BES:%'
  ) t ON t.`account_id` = c.`account_id` AND t.`date` = c.`date` AND t.`note` = c.`note` AND t.`part` = c.`part` AND t.`amt` = c.`amt` AND t.`n` = c.`n`
) m
WHERE `cash_movements`.`id` = m.`cash_id`;
