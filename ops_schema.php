<?php
// ops_schema.php
// Shared helpers for the Penske, markdown and weekly 1:1 endpoints.
// Creates their tables on first use (same approach as truck_inspections),
// so no manual migration is needed on the live server.

require_once __DIR__ . '/db_connection_info.php';

function ensureOpsTables(PDO $conn) {
    static $done = false;
    if ($done) {
        return;
    }
    $sql = file_get_contents(__DIR__ . '/database/schema.sql');
    // Only run the CREATE statements for the tables this file owns.
    foreach (['penske_transactions', 'markdowns', 'one_on_ones'] as $table) {
        if (preg_match('/CREATE TABLE IF NOT EXISTS ' . $table . ' \(.*?\) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;/s', $sql, $m)) {
            $conn->exec($m[0]);
        }
    }
    $done = true;
}

function jsonResponse($data, $code = 200) {
    http_response_code($code);
    header('Content-Type: application/json');
    header('Cache-Control: no-store');
    echo json_encode($data);
    exit;
}

function jsonError($message, $code = 422) {
    jsonResponse(['status' => 'error', 'message' => $message], $code);
}

function postValue($key, $default = null) {
    if (!isset($_POST[$key])) {
        return $default;
    }
    $value = is_string($_POST[$key]) ? trim($_POST[$key]) : $_POST[$key];
    return $value === '' ? $default : $value;
}

function isValidDate($value) {
    if (!is_string($value)) {
        return false;
    }
    $d = DateTime::createFromFormat('Y-m-d', $value);
    return $d && $d->format('Y-m-d') === $value;
}

function getDateParam($key, $fallback) {
    $value = isset($_GET[$key]) ? trim($_GET[$key]) : '';
    return isValidDate($value) ? $value : $fallback;
}

function currentWeekRange() {
    $monday = new DateTime('monday this week');
    $sunday = (clone $monday)->modify('+6 days');
    return [$monday->format('Y-m-d'), $sunday->format('Y-m-d')];
}

// Markdown reason and training issue options, shared with the front end.
const MARKDOWN_REASONS = [
    'equipment_malfunction' => 'Equipment not working / malfunction',
    'missing_accessories'   => 'Missing parts or accessories',
    'customer_operation'    => 'Customer could not operate equipment',
    'returned_early'        => 'Returned early / not used',
    'pricing_error'         => 'Pricing or contract error',
    'customer_service'      => 'Customer service recovery',
    'other'                 => 'Other',
];

const MARKDOWN_TRAINING_ISSUES = [
    'none'                  => 'No training issue',
    'equipment_not_checked' => 'Equipment not checked before rental',
    'accessories_not_verified' => 'Accessories not verified at rental',
    'no_walkthrough'        => 'No operation walkthrough with customer',
    'other'                 => 'Other training issue',
];

try {
    ensureOpsTables($conn);
} catch (Throwable $e) {
    jsonError('Database setup failed: ' . $e->getMessage(), 500);
}
