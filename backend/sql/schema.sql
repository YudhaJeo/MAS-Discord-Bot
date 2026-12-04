CREATE DATABASE IF NOT EXISTS `a_mas_discord_bot`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `a_mas_discord_bot`;

CREATE TABLE IF NOT EXISTS `tb_valetax_vip` (
  `id` int NOT NULL AUTO_INCREMENT,
  `email` varchar(190) NOT NULL,
  `phone_number` varchar(20) DEFAULT NULL,
  `trading_account_id` varchar(64) DEFAULT NULL,
  `member_type` enum('asli','titipan') NOT NULL DEFAULT 'asli',
  `last_activity_at` datetime DEFAULT NULL,
  `discord_id` varchar(32) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_email` (`email`),
  KEY `idx_phone_number` (`phone_number`),
  KEY `idx_trading_account_id` (`trading_account_id`),
  KEY `idx_member_type` (`member_type`),
  KEY `idx_last_activity_at` (`last_activity_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `tb_vip_trading_accounts` (
  `id` int NOT NULL AUTO_INCREMENT,
  `vip_id` int NOT NULL,
  `login` varchar(64) NOT NULL,
  `account_email` varchar(190) DEFAULT NULL,
  `direct_partner_email` varchar(190) DEFAULT NULL,
  `partner_level` int DEFAULT NULL,
  `account_type` varchar(64) DEFAULT NULL,
  `server` varchar(100) DEFAULT NULL,
  `platform` varchar(32) DEFAULT NULL,
  `currency` varchar(16) DEFAULT NULL,
  `balance` decimal(18,2) DEFAULT NULL,
  `equity` decimal(18,2) DEFAULT NULL,
  `is_monitored` tinyint(1) NOT NULL DEFAULT 1,
  `last_activity_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_vip_login` (`vip_id`,`login`),
  KEY `idx_login` (`login`),
  KEY `idx_is_monitored` (`is_monitored`),
  KEY `idx_last_activity_at` (`last_activity_at`),
  KEY `idx_account_email` (`account_email`),
  KEY `idx_direct_partner_email` (`direct_partner_email`),
  CONSTRAINT `fk_vip_trading_accounts_vip` FOREIGN KEY (`vip_id`) REFERENCES `tb_valetax_vip` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `tb_vip_audit_logs` (
  `id` int NOT NULL AUTO_INCREMENT,
  `action` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `event_type` enum('joined','revoked','recovered') COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `revocation_reason` enum('none','admin_manual','system_inactive_14d') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'none',
  `email` varchar(190) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `phone_number` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `trading_account_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `member_type` enum('asli','titipan') COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `discord_id` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `description` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `ip_address` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `is_recovered` tinyint(1) NOT NULL DEFAULT 0,
  `recovered_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_action` (`action`),
  KEY `idx_discord_id` (`discord_id`),
  KEY `idx_created_at` (`created_at`),
  KEY `idx_phone_number` (`phone_number`),
  KEY `idx_event_type` (`event_type`),
  KEY `idx_revocation_reason` (`revocation_reason`),
  KEY `idx_member_type` (`member_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
