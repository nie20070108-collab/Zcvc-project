-- CreateTable
CREATE TABLE `site_config_versions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `config_json` JSON NOT NULL,
    `created_by` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `published_at` DATETIME(3) NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `site_config` (
    `id` INTEGER NOT NULL DEFAULT 1,
    `published_version_id` BIGINT UNSIGNED NULL,

    UNIQUE INDEX `site_config_published_version_id_key`(`published_version_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `content_categories` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(100) NOT NULL,
    `slug` VARCHAR(120) NOT NULL,
    `status` ENUM('ACTIVE', 'DISABLED') NOT NULL DEFAULT 'ACTIVE',
    `sort_order` INTEGER NOT NULL DEFAULT 0,

    UNIQUE INDEX `content_categories_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `contents` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `slug` VARCHAR(120) NOT NULL,
    `category_id` BIGINT UNSIGNED NOT NULL,
    `status` ENUM('DRAFT', 'PUBLISHED', 'OFFLINE') NOT NULL DEFAULT 'DRAFT',
    `published_version_id` BIGINT UNSIGNED NULL,
    `created_by` BIGINT UNSIGNED NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `contents_slug_key`(`slug`),
    UNIQUE INDEX `contents_published_version_id_key`(`published_version_id`),
    INDEX `contents_category_id_status_idx`(`category_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `content_versions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `content_id` BIGINT UNSIGNED NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `summary` VARCHAR(300) NULL,
    `body_json` JSON NULL,
    `cover_media_id` BIGINT UNSIGNED NULL,
    `version` INTEGER NOT NULL,
    `created_by` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `content_versions_content_id_version_key`(`content_id`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `media` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `storage_key` VARCHAR(255) NOT NULL,
    `mime_type` VARCHAR(100) NOT NULL,
    `size_bytes` INTEGER UNSIGNED NOT NULL,
    `width` INTEGER UNSIGNED NOT NULL,
    `height` INTEGER UNSIGNED NOT NULL,
    `created_by` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `media_storage_key_key`(`storage_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `media_references` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `media_id` BIGINT UNSIGNED NOT NULL,
    `entity_type` VARCHAR(64) NOT NULL,
    `entity_id` BIGINT UNSIGNED NOT NULL,
    `version_id` BIGINT UNSIGNED NOT NULL,

    UNIQUE INDEX `media_references_media_id_entity_type_entity_id_version_id_key`(`media_id`, `entity_type`, `entity_id`, `version_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `question_categories` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(100) NOT NULL,
    `status` ENUM('ACTIVE', 'DISABLED') NOT NULL DEFAULT 'ACTIVE',

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `questions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `category_id` BIGINT UNSIGNED NOT NULL,
    `type` ENUM('SINGLE', 'MULTIPLE', 'TRUE_FALSE') NOT NULL,
    `title` VARCHAR(2000) NOT NULL,
    `analysis` TEXT NULL,
    `status` ENUM('ACTIVE', 'DISABLED') NOT NULL DEFAULT 'ACTIVE',
    `created_by` BIGINT UNSIGNED NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `questions_type_status_idx`(`type`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `question_options` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `question_id` BIGINT UNSIGNED NOT NULL,
    `content` VARCHAR(500) NOT NULL,
    `is_correct` BOOLEAN NOT NULL,
    `sort_order` INTEGER NOT NULL,

    UNIQUE INDEX `question_options_question_id_sort_order_key`(`question_id`, `sort_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `competitions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `title` VARCHAR(120) NOT NULL,
    `description` TEXT NOT NULL,
    `status` ENUM('DRAFT', 'PUBLISHED', 'ENDED') NOT NULL DEFAULT 'DRAFT',
    `start_at` DATETIME(3) NOT NULL,
    `end_at` DATETIME(3) NOT NULL,
    `effective_end_at` DATETIME(3) NULL,
    `duration_seconds` INTEGER UNSIGNED NOT NULL,
    `result_policy` ENUM('NEVER', 'AFTER_SUBMIT', 'AFTER_END') NOT NULL DEFAULT 'AFTER_SUBMIT',
    `ranking_enabled` BOOLEAN NOT NULL DEFAULT false,
    `published_at` DATETIME(3) NULL,

    INDEX `competitions_status_start_at_end_at_idx`(`status`, `start_at`, `end_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `competition_questions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `competition_id` BIGINT UNSIGNED NOT NULL,
    `source_question_id` BIGINT UNSIGNED NULL,
    `ordinal` INTEGER UNSIGNED NOT NULL,
    `score` INTEGER UNSIGNED NOT NULL,
    `question_json` JSON NOT NULL,
    `answer_key_json` JSON NOT NULL,
    `analysis_json` JSON NULL,

    UNIQUE INDEX `competition_questions_competition_id_ordinal_key`(`competition_id`, `ordinal`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `participant_sessions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,

    UNIQUE INDEX `participant_sessions_token_hash_key`(`token_hash`),
    INDEX `participant_sessions_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attempts` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `competition_id` BIGINT UNSIGNED NOT NULL,
    `participant_session_id` BIGINT UNSIGNED NOT NULL,
    `participant_name` VARCHAR(50) NOT NULL,
    `phone_ciphertext` VARCHAR(512) NOT NULL,
    `phone_lookup_hmac` CHAR(64) NOT NULL,
    `status` ENUM('IN_PROGRESS', 'SUBMITTED', 'EXPIRED') NOT NULL DEFAULT 'IN_PROGRESS',
    `started_at` DATETIME(3) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `submitted_at` DATETIME(3) NULL,
    `finalized_at` DATETIME(3) NULL,
    `effective_finish_at` DATETIME(3) NULL,
    `total_score` INTEGER UNSIGNED NULL,

    INDEX `attempts_status_expires_at_idx`(`status`, `expires_at`),
    INDEX `attempts_competition_id_total_score_idx`(`competition_id`, `total_score`),
    INDEX `attempts_competition_id_phone_lookup_hmac_idx`(`competition_id`, `phone_lookup_hmac`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `start_idempotency` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `participant_session_id` BIGINT UNSIGNED NOT NULL,
    `competition_id` BIGINT UNSIGNED NOT NULL,
    `key_hash` CHAR(64) NOT NULL,
    `request_hash` CHAR(64) NOT NULL,
    `attempt_id` BIGINT UNSIGNED NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,

    INDEX `start_idempotency_expires_at_idx`(`expires_at`),
    UNIQUE INDEX `start_idempotency_participant_session_id_competition_id_key__key`(`participant_session_id`, `competition_id`, `key_hash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attempt_questions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `attempt_id` BIGINT UNSIGNED NOT NULL,
    `competition_question_id` BIGINT UNSIGNED NOT NULL,
    `ordinal` INTEGER UNSIGNED NOT NULL,
    `question_json` JSON NOT NULL,
    `answer_key_json` JSON NOT NULL,
    `analysis_json` JSON NULL,
    `max_score` INTEGER UNSIGNED NOT NULL,

    UNIQUE INDEX `attempt_questions_attempt_id_ordinal_key`(`attempt_id`, `ordinal`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attempt_answers` (
    `attempt_question_id` BIGINT UNSIGNED NOT NULL,
    `selected_option_ids` JSON NOT NULL,
    `revision` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `saved_at` DATETIME(3) NOT NULL,
    `awarded_score` INTEGER UNSIGNED NULL,

    PRIMARY KEY (`attempt_question_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `site_config` ADD CONSTRAINT `site_config_published_version_id_fkey` FOREIGN KEY (`published_version_id`) REFERENCES `site_config_versions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `contents` ADD CONSTRAINT `contents_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `content_categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `contents` ADD CONSTRAINT `contents_published_version_id_fkey` FOREIGN KEY (`published_version_id`) REFERENCES `content_versions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `content_versions` ADD CONSTRAINT `content_versions_content_id_fkey` FOREIGN KEY (`content_id`) REFERENCES `contents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `content_versions` ADD CONSTRAINT `content_versions_cover_media_id_fkey` FOREIGN KEY (`cover_media_id`) REFERENCES `media`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `media_references` ADD CONSTRAINT `media_references_media_id_fkey` FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questions` ADD CONSTRAINT `questions_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `question_categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `question_options` ADD CONSTRAINT `question_options_question_id_fkey` FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `competition_questions` ADD CONSTRAINT `competition_questions_competition_id_fkey` FOREIGN KEY (`competition_id`) REFERENCES `competitions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `competition_questions` ADD CONSTRAINT `competition_questions_source_question_id_fkey` FOREIGN KEY (`source_question_id`) REFERENCES `questions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `attempts` ADD CONSTRAINT `attempts_competition_id_fkey` FOREIGN KEY (`competition_id`) REFERENCES `competitions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `attempts` ADD CONSTRAINT `attempts_participant_session_id_fkey` FOREIGN KEY (`participant_session_id`) REFERENCES `participant_sessions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `start_idempotency` ADD CONSTRAINT `start_idempotency_participant_session_id_fkey` FOREIGN KEY (`participant_session_id`) REFERENCES `participant_sessions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `start_idempotency` ADD CONSTRAINT `start_idempotency_competition_id_fkey` FOREIGN KEY (`competition_id`) REFERENCES `competitions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `start_idempotency` ADD CONSTRAINT `start_idempotency_attempt_id_fkey` FOREIGN KEY (`attempt_id`) REFERENCES `attempts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `attempt_questions` ADD CONSTRAINT `attempt_questions_attempt_id_fkey` FOREIGN KEY (`attempt_id`) REFERENCES `attempts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `attempt_questions` ADD CONSTRAINT `attempt_questions_competition_question_id_fkey` FOREIGN KEY (`competition_question_id`) REFERENCES `competition_questions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `attempt_answers` ADD CONSTRAINT `attempt_answers_attempt_question_id_fkey` FOREIGN KEY (`attempt_question_id`) REFERENCES `attempt_questions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

