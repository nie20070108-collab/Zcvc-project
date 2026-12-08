CREATE TABLE `offline_results` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `competition_id` BIGINT UNSIGNED NOT NULL,
  `participant_name` VARCHAR(50) NOT NULL,
  `phone_ciphertext` VARCHAR(512) NOT NULL,
  `phone_lookup_hmac` CHAR(64) NOT NULL,
  `dedup_hash` CHAR(64) NOT NULL,
  `score` INTEGER UNSIGNED NOT NULL,
  `completed_at` DATETIME(3) NOT NULL,
  `imported_by` BIGINT UNSIGNED NOT NULL,
  `imported_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `offline_results_dedup_hash_key`(`dedup_hash`),
  INDEX `offline_results_competition_id_completed_at_idx`(`competition_id`, `completed_at`),
  PRIMARY KEY (`id`),
  CONSTRAINT `offline_results_competition_id_fkey` FOREIGN KEY (`competition_id`) REFERENCES `competitions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
