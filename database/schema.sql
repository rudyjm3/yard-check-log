-- Equip Flow / Yard Check Log database schema (MySQL / MariaDB)
--
-- Run this once on a fresh database to create every table the app uses.
-- Tables are created with IF NOT EXISTS, so it is safe to re-run.
-- The original tables (equipment, yard_checks, yard_check_equipment_status,
-- truck_inspections) are documented here from the queries the PHP files run.
-- The newer tables (penske_transactions, markdowns, one_on_ones) are also
-- created automatically by ops_schema.php the first time they are used.

CREATE TABLE IF NOT EXISTS equipment (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  unit_id VARCHAR(50) NOT NULL,
  equipment_name VARCHAR(255) NOT NULL,
  manufacturer VARCHAR(255) NULL,
  model VARCHAR(255) NULL,
  image_url VARCHAR(500) NULL,
  rental_rate_4h DECIMAL(10,2) NULL,
  rental_rate_daily DECIMAL(10,2) NULL,
  rental_rate_weekly DECIMAL(10,2) NULL,
  rental_rate_monthly DECIMAL(10,2) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  display_order INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS yard_checks (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_name VARCHAR(255) NOT NULL,
  date DATE NOT NULL,
  check_time ENUM('AM','PM') NOT NULL,
  submission_time TIME NULL,
  submission_date_time DATETIME NULL,
  KEY idx_yard_checks_date (date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS yard_check_equipment_status (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  yard_check_id INT UNSIGNED NOT NULL,
  equipment_id INT UNSIGNED NOT NULL,
  equipment_status VARCHAR(50) NOT NULL, -- 'Available' | 'Rented' | 'Out of Service'
  KEY idx_yces_check (yard_check_id),
  KEY idx_yces_equipment (equipment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS truck_inspections (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  form_type ENUM('pro','rental') NOT NULL,
  inspection_date DATE NOT NULL,
  inspected_by VARCHAR(255) NOT NULL,
  truck_fluids JSON NULL,
  truck_exterior JSON NULL,
  truck_interior JSON NULL,
  inspection_comments TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Penske truck hiker drop-offs and pick-ups. A hiker submits the form,
-- then a store associate confirms it.
CREATE TABLE IF NOT EXISTS penske_transactions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  transaction_type ENUM('dropoff','pickup') NOT NULL,
  transaction_date DATE NOT NULL,
  transaction_time TIME NOT NULL,
  hiker_name VARCHAR(255) NOT NULL,
  truck_number VARCHAR(50) NOT NULL,
  odometer_reading INT UNSIGNED NULL,
  fuel_level VARCHAR(10) NULL,
  towing_number VARCHAR(100) NULL,
  notes TEXT NULL,
  status ENUM('pending','confirmed') NOT NULL DEFAULT 'pending',
  confirmed_by VARCHAR(255) NULL,
  confirmed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_penske_status (status),
  KEY idx_penske_date (transaction_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Markdowns associates give on rental agreements, reviewed weekly.
CREATE TABLE IF NOT EXISTS markdowns (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  markdown_date DATE NOT NULL,
  rental_agreement_number VARCHAR(100) NOT NULL,
  associate_name VARCHAR(255) NOT NULL,
  reason_category VARCHAR(50) NOT NULL,
  reason_details TEXT NULL,
  amount DECIMAL(10,2) NOT NULL,
  review_status ENUM('pending','valid','invalid') NOT NULL DEFAULT 'pending',
  training_issue VARCHAR(50) NULL,
  review_notes TEXT NULL,
  reviewed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_markdowns_date (markdown_date),
  KEY idx_markdowns_associate (associate_name),
  KEY idx_markdowns_status (review_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Weekly 1:1 conversations with each associate.
CREATE TABLE IF NOT EXISTS one_on_ones (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  meeting_date DATE NOT NULL,
  week_start DATE NOT NULL,
  week_end DATE NOT NULL,
  ds_name VARCHAR(255) NULL,
  associate_name VARCHAR(255) NOT NULL,
  metrics JSON NULL,          -- sales plan/actual, AvF, DP %, VOC, GET, ROPIS, etc.
  markdown_snapshot JSON NULL, -- markdown totals from the log when the 1:1 was saved
  notes JSON NULL,            -- opportunities, actions, roadblocks, resources, strengths
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_one_on_ones_week (week_start),
  KEY idx_one_on_ones_associate (associate_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
