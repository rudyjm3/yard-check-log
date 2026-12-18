<?php
// dashboard_summary.php
// Live numbers for the dashboard: most-rented large equipment this week,
// Penske submissions waiting for confirmation, and markdowns waiting for review.

require_once __DIR__ . '/ops_schema.php';

try {
    [$weekStart, $weekEnd] = currentWeekRange();
    $start = getDateParam('start', $weekStart);
    $end = getDateParam('end', $weekEnd);
    $limit = max(1, min(10, (int) ($_GET['limit'] ?? 3)));

    $stmt = $conn->prepare("
        SELECT e.id, e.unit_id, e.equipment_name, e.image_url, COUNT(DISTINCT yc.date) AS days_rented
        FROM yard_check_equipment_status yces
        JOIN yard_checks yc ON yces.yard_check_id = yc.id
        JOIN equipment e ON yces.equipment_id = e.id
        WHERE yces.equipment_status = 'Rented'
          AND e.is_active = 1
          AND yc.date BETWEEN :start AND :end
        GROUP BY e.id, e.unit_id, e.equipment_name, e.image_url
        ORDER BY days_rented DESC, e.display_order ASC
        LIMIT $limit
    ");
    $stmt->execute([':start' => $start, ':end' => $end]);
    $popular = array_map(function ($row) {
        $row['days_rented'] = (int) $row['days_rented'];
        return $row;
    }, $stmt->fetchAll(PDO::FETCH_ASSOC));

    $pendingPenske = (int) $conn->query("SELECT COUNT(*) FROM penske_transactions WHERE status = 'pending'")->fetchColumn();
    $pendingMarkdowns = (int) $conn->query("SELECT COUNT(*) FROM markdowns WHERE review_status = 'pending'")->fetchColumn();
    $oldestPendingMarkdown = $conn->query("SELECT MIN(markdown_date) FROM markdowns WHERE review_status = 'pending'")->fetchColumn() ?: null;

    jsonResponse([
        'status' => 'success',
        'start' => $start,
        'end' => $end,
        'popular_equipment' => $popular,
        'pending_penske' => $pendingPenske,
        'pending_markdowns' => $pendingMarkdowns,
        'oldest_pending_markdown_date' => $oldestPendingMarkdown,
    ]);
} catch (Throwable $e) {
    jsonError('Server error: ' . $e->getMessage(), 500);
}
