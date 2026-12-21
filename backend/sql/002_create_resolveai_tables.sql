-- Additive migration for ResolveAI complaint resolution, RAG registry, and technician workflows.
-- Preserves existing users table and never drops or truncates existing data.

CREATE TABLE IF NOT EXISTS complaints (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ticket_code VARCHAR(32) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  appliance_type VARCHAR(64) NOT NULL,
  brand VARCHAR(80) NOT NULL DEFAULT '',
  model VARCHAR(100) NOT NULL DEFAULT '',
  complaint_category VARCHAR(80) NOT NULL DEFAULT 'general_support',
  issue_summary VARCHAR(255) NOT NULL,
  issue_signature VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  priority ENUM('low', 'medium', 'high', 'critical') NOT NULL DEFAULT 'medium',
  safety_risk ENUM('low', 'moderate', 'high', 'critical') NOT NULL DEFAULT 'low',
  status ENUM('Open', 'In Progress', 'Escalated', 'Resolved') NOT NULL DEFAULT 'Open',
  repeat_count INT UNSIGNED NOT NULL DEFAULT 1,
  parent_ticket_id BIGINT UNSIGNED NULL,
  ai_solution_summary TEXT NULL,
  rag_sources_json JSON NULL,
  vision_analysis_json JSON NULL,
  safety_warnings_json JSON NULL,
  agent_trace_json JSON NULL,
  needs_customer_confirmation TINYINT(1) NOT NULL DEFAULT 0,
  customer_confirmed_resolved TINYINT(1) NOT NULL DEFAULT 0,
  escalated_reason VARCHAR(255) NULL,
  escalated_at TIMESTAMP NULL,
  overdue_after TIMESTAMP NULL,
  last_customer_activity_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_complaints_ticket_code (ticket_code),
  KEY idx_complaints_user_status (user_id, status),
  KEY idx_complaints_appliance_sig (appliance_type, issue_signature),
  KEY idx_complaints_status_overdue (status, overdue_after)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS complaint_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  complaint_id BIGINT UNSIGNED NOT NULL,
  sender_type ENUM('customer', 'ai_agent', 'admin', 'technician', 'system') NOT NULL,
  agent_name VARCHAR(80) NULL,
  message_text TEXT NOT NULL,
  metadata_json JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_complaint_messages_complaint (complaint_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS knowledge_documents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  doc_slug VARCHAR(120) NOT NULL,
  title VARCHAR(200) NOT NULL,
  appliance_type VARCHAR(64) NOT NULL,
  brand VARCHAR(80) NOT NULL DEFAULT 'Generic',
  model VARCHAR(100) NOT NULL DEFAULT '',
  doc_category ENUM('manual', 'troubleshooting', 'error_code', 'maintenance', 'warranty') NOT NULL DEFAULT 'troubleshooting',
  source_attribution VARCHAR(255) NOT NULL,
  chunk_count INT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_knowledge_doc_slug (doc_slug),
  KEY idx_knowledge_appliance_brand (appliance_type, brand)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS technician_profiles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  appliance_expertise_json JSON NOT NULL,
  brand_expertise_json JSON NOT NULL,
  service_area VARCHAR(160) NOT NULL,
  is_available TINYINT(1) NOT NULL DEFAULT 1,
  phone VARCHAR(40) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_technician_user_id (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS technician_bookings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_code VARCHAR(32) NOT NULL,
  complaint_id BIGINT UNSIGNED NOT NULL,
  customer_user_id BIGINT UNSIGNED NOT NULL,
  technician_user_id BIGINT UNSIGNED NOT NULL,
  preferred_date VARCHAR(40) NULL,
  customer_notes TEXT NULL,
  status ENUM('Pending', 'Accepted', 'Rejected', 'In Service', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Pending',
  technician_notes TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_booking_code (booking_code),
  KEY idx_booking_complaint (complaint_id),
  KEY idx_booking_technician (technician_user_id, status),
  KEY idx_booking_customer (customer_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
