<?php
// one_on_ones.php
// GET  [?associate=Name][&limit=50]           -> list saved weekly 1:1s
// GET  ?id=N                                   -> one 1:1
// GET  ?metrics=1&associate=Name&start=&end=   -> markdown totals from the log for the week
//                                                 (associate + department) and the associate's last 1:1
// POST action=save   -> create or update (id optional)
// POST action=delete -> id

require_once __DIR__ . '/ops_schema.php';
require_once __DIR__ . '/markdowns.php';

const ONE_ON_ONE_METRIC_FIELDS = [
    'sales_plan', 'actual_sales', 'avf', 'contracts_created', 'contracts_closed',
    'dp_store', 'dp_associate', 'voc_ltra', 'rental_get', 'ropis', 'markdowns_pct',
    'critical_down', 'tech_contract_activity',
];
const ONE_ON_ONE_NOTE_FIELDS = [
    'rc_opportunities', 'rc_actions', 'associate_opportunities', 'associate_actions',
    'roadblocks', 'resources', 'strengths',
];

function decodeOneOnOne($row) {
    foreach (['metrics', 'markdown_snapshot', 'notes'] as $col) {
        $row[$col] = $row[$col] ? json_decode($row[$col], true) : new stdClass();
    }
    return $row;
}

function weeklyMarkdownMetrics(PDO $conn, $associate, $start, $end) {
    return [
        'associate' => $associate ? markdownSummary($conn, $start, $end, $associate) : null,
        'department' => markdownSummary($conn, $start, $end),
    ];
}

try {
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        [$weekStart, $weekEnd] = currentWeekRange();

        if (!empty($_GET['metrics'])) {
            $associate = trim($_GET['associate'] ?? '');
            $start = getDateParam('start', $weekStart);
            $end = getDateParam('end', $weekEnd);
            $previous = null;
            if ($associate !== '') {
                $stmt = $conn->prepare('SELECT * FROM one_on_ones WHERE associate_name = :a AND week_start < :start
                    ORDER BY week_start DESC LIMIT 1');
                $stmt->execute([':a' => $associate, ':start' => $start]);
                $prev = $stmt->fetch(PDO::FETCH_ASSOC);
                $previous = $prev ? decodeOneOnOne($prev) : null;
            }
            jsonResponse([
                'status' => 'success',
                'start' => $start,
                'end' => $end,
                'markdowns' => weeklyMarkdownMetrics($conn, $associate ?: null, $start, $end),
                'previous' => $previous,
            ]);
        }

        if (isset($_GET['id'])) {
            $stmt = $conn->prepare('SELECT * FROM one_on_ones WHERE id = :id');
            $stmt->execute([':id' => (int) $_GET['id']]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$row) {
                jsonError('1:1 not found.', 404);
            }
            jsonResponse(['status' => 'success', 'one_on_one' => decodeOneOnOne($row)]);
        }

        $limit = max(1, min(200, (int) ($_GET['limit'] ?? 50)));
        $sql = 'SELECT * FROM one_on_ones';
        $params = [];
        if (!empty($_GET['associate'])) {
            $sql .= ' WHERE associate_name = :a';
            $params[':a'] = trim($_GET['associate']);
        }
        $sql .= " ORDER BY week_start DESC, meeting_date DESC LIMIT $limit";
        $stmt = $conn->prepare($sql);
        $stmt->execute($params);
        $rows = array_map('decodeOneOnOne', $stmt->fetchAll(PDO::FETCH_ASSOC));
        jsonResponse(['status' => 'success', 'one_on_ones' => $rows] + markdownOptions($conn));
    }

    $action = postValue('action', 'save');

    if ($action === 'save') {
        $meetingDate = postValue('meeting_date');
        $start = postValue('week_start');
        $end = postValue('week_end');
        $associate = postValue('associate_name');
        if (!isValidDate($meetingDate) || !isValidDate($start) || !isValidDate($end) || !$associate) {
            jsonError('Meeting date, week start/end and associate name are required.');
        }
        if ($end < $start) {
            jsonError('Week end must be on or after week start.');
        }
        $metrics = [];
        foreach (ONE_ON_ONE_METRIC_FIELDS as $f) {
            $metrics[$f] = postValue($f);
        }
        $notes = [];
        foreach (ONE_ON_ONE_NOTE_FIELDS as $f) {
            $notes[$f] = postValue($f);
        }
        $params = [
            ':meeting_date' => $meetingDate,
            ':week_start' => $start,
            ':week_end' => $end,
            ':ds_name' => postValue('ds_name'),
            ':associate' => $associate,
            ':metrics' => json_encode($metrics, JSON_UNESCAPED_UNICODE),
            ':snapshot' => json_encode(weeklyMarkdownMetrics($conn, $associate, $start, $end), JSON_UNESCAPED_UNICODE),
            ':notes' => json_encode($notes, JSON_UNESCAPED_UNICODE),
        ];
        $id = (int) postValue('id', 0);
        if ($id > 0) {
            $params[':id'] = $id;
            $stmt = $conn->prepare('UPDATE one_on_ones SET meeting_date = :meeting_date, week_start = :week_start, week_end = :week_end,
                ds_name = :ds_name, associate_name = :associate, metrics = :metrics, markdown_snapshot = :snapshot, notes = :notes WHERE id = :id');
            $stmt->execute($params);
            jsonResponse(['status' => 'success', 'message' => '1:1 updated.', 'id' => $id]);
        }
        $stmt = $conn->prepare('INSERT INTO one_on_ones (meeting_date, week_start, week_end, ds_name, associate_name, metrics, markdown_snapshot, notes)
            VALUES (:meeting_date, :week_start, :week_end, :ds_name, :associate, :metrics, :snapshot, :notes)');
        $stmt->execute($params);
        jsonResponse(['status' => 'success', 'message' => '1:1 saved.', 'id' => (int) $conn->lastInsertId()]);
    }

    if ($action === 'delete') {
        $id = (int) postValue('id', 0);
        if ($id <= 0) {
            jsonError('Missing 1:1 id.');
        }
        $stmt = $conn->prepare('DELETE FROM one_on_ones WHERE id = :id');
        $stmt->execute([':id' => $id]);
        jsonResponse(['status' => 'success', 'message' => '1:1 deleted.']);
    }

    jsonError('Unknown action.');
} catch (Throwable $e) {
    jsonError('Server error: ' . $e->getMessage(), 500);
}
