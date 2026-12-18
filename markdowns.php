<?php
// markdowns.php
// GET  ?start=YYYY-MM-DD&end=YYYY-MM-DD[&associate=Name][&status=pending|valid|invalid]
//      -> markdowns in the range, with totals per associate and for the department
// GET  ?options=1 -> reason / training issue options and known associate names
// POST action=save   -> create or edit a markdown (id optional)
// POST action=review -> manager review: id, review_status, training_issue, review_notes
// POST action=delete -> id

require_once __DIR__ . '/ops_schema.php';

function markdownOptions(PDO $conn) {
    $names = $conn->query("SELECT DISTINCT associate_name FROM markdowns
        UNION SELECT DISTINCT associate_name FROM one_on_ones ORDER BY 1")->fetchAll(PDO::FETCH_COLUMN);
    return [
        'reasons' => MARKDOWN_REASONS,
        'training_issues' => MARKDOWN_TRAINING_ISSUES,
        'associates' => $names,
    ];
}

// Totals for a date range, optionally for one associate. Used here and by one_on_ones.php.
function markdownSummary(PDO $conn, $start, $end, $associate = null) {
    $sql = "SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total,
                SUM(review_status = 'pending') AS pending,
                SUM(review_status = 'valid') AS valid,
                SUM(review_status = 'invalid') AS invalid,
                COALESCE(SUM(CASE WHEN review_status = 'invalid' THEN amount END), 0) AS invalid_total,
                SUM(training_issue IS NOT NULL AND training_issue <> 'none') AS training_flags
            FROM markdowns WHERE markdown_date BETWEEN :start AND :end";
    $params = [':start' => $start, ':end' => $end];
    if ($associate) {
        $sql .= ' AND associate_name = :associate';
        $params[':associate'] = $associate;
    }
    $stmt = $conn->prepare($sql);
    $stmt->execute($params);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    foreach (['count', 'pending', 'valid', 'invalid', 'training_flags'] as $k) {
        $row[$k] = (int) $row[$k];
    }
    $row['total'] = round((float) $row['total'], 2);
    $row['invalid_total'] = round((float) $row['invalid_total'], 2);

    $issueSql = "SELECT training_issue, COUNT(*) AS count FROM markdowns
        WHERE markdown_date BETWEEN :start AND :end AND training_issue IS NOT NULL AND training_issue <> 'none'";
    if ($associate) {
        $issueSql .= ' AND associate_name = :associate';
    }
    $issueSql .= ' GROUP BY training_issue ORDER BY count DESC';
    $stmt = $conn->prepare($issueSql);
    $stmt->execute($params);
    $row['training_issues'] = array_map(function ($r) {
        return [
            'key' => $r['training_issue'],
            'label' => MARKDOWN_TRAINING_ISSUES[$r['training_issue']] ?? $r['training_issue'],
            'count' => (int) $r['count'],
        ];
    }, $stmt->fetchAll(PDO::FETCH_ASSOC));
    return $row;
}

if (basename($_SERVER['SCRIPT_FILENAME']) !== basename(__FILE__)) {
    return; // included for markdownSummary()
}

try {
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        if (!empty($_GET['options'])) {
            jsonResponse(['status' => 'success'] + markdownOptions($conn));
        }
        if (isset($_GET['pending_count'])) {
            $count = (int) $conn->query("SELECT COUNT(*) FROM markdowns WHERE review_status = 'pending'")->fetchColumn();
            jsonResponse(['status' => 'success', 'pending_count' => $count]);
        }

        [$weekStart, $weekEnd] = currentWeekRange();
        $start = getDateParam('start', $weekStart);
        $end = getDateParam('end', $weekEnd);
        $associate = isset($_GET['associate']) && $_GET['associate'] !== '' ? trim($_GET['associate']) : null;
        $status = $_GET['status'] ?? '';

        $sql = 'SELECT * FROM markdowns WHERE markdown_date BETWEEN :start AND :end';
        $params = [':start' => $start, ':end' => $end];
        if ($associate) {
            $sql .= ' AND associate_name = :associate';
            $params[':associate'] = $associate;
        }
        if (in_array($status, ['pending', 'valid', 'invalid'], true)) {
            $sql .= ' AND review_status = :status';
            $params[':status'] = $status;
        }
        $sql .= ' ORDER BY markdown_date DESC, id DESC';
        $stmt = $conn->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $byAssociate = $conn->prepare("SELECT associate_name, COUNT(*) AS count, SUM(amount) AS total,
                SUM(review_status = 'pending') AS pending, SUM(review_status = 'invalid') AS invalid,
                SUM(training_issue IS NOT NULL AND training_issue <> 'none') AS training_flags
            FROM markdowns WHERE markdown_date BETWEEN :start AND :end
            GROUP BY associate_name ORDER BY total DESC");
        $byAssociate->execute([':start' => $start, ':end' => $end]);

        jsonResponse([
            'status' => 'success',
            'start' => $start,
            'end' => $end,
            'markdowns' => $rows,
            'department' => markdownSummary($conn, $start, $end),
            'by_associate' => $byAssociate->fetchAll(PDO::FETCH_ASSOC),
        ] + markdownOptions($conn));
    }

    $action = postValue('action', 'save');

    if ($action === 'save') {
        $date = postValue('markdown_date');
        $ra = postValue('rental_agreement_number');
        $associate = postValue('associate_name');
        $reason = postValue('reason_category');
        $details = postValue('reason_details');
        $amount = postValue('amount');
        if (!isValidDate($date) || !$ra || !$associate) {
            jsonError('Date, rental agreement number and associate name are required.');
        }
        if (!isset(MARKDOWN_REASONS[$reason])) {
            jsonError('Choose a reason for the markdown.');
        }
        if ($reason === 'other' && !$details) {
            jsonError('Describe the reason when choosing "Other".');
        }
        if (!is_numeric($amount) || (float) $amount <= 0) {
            jsonError('Enter the markdown amount in dollars.');
        }
        $params = [
            ':date' => $date,
            ':ra' => $ra,
            ':associate' => $associate,
            ':reason' => $reason,
            ':details' => $details,
            ':amount' => round((float) $amount, 2),
        ];
        $id = (int) postValue('id', 0);
        if ($id > 0) {
            $params[':id'] = $id;
            $stmt = $conn->prepare('UPDATE markdowns SET markdown_date = :date, rental_agreement_number = :ra,
                associate_name = :associate, reason_category = :reason, reason_details = :details, amount = :amount WHERE id = :id');
            $stmt->execute($params);
            jsonResponse(['status' => 'success', 'message' => 'Markdown updated.', 'id' => $id]);
        }
        $stmt = $conn->prepare('INSERT INTO markdowns (markdown_date, rental_agreement_number, associate_name, reason_category, reason_details, amount)
            VALUES (:date, :ra, :associate, :reason, :details, :amount)');
        $stmt->execute($params);
        jsonResponse(['status' => 'success', 'message' => 'Markdown logged.', 'id' => (int) $conn->lastInsertId()]);
    }

    $id = (int) postValue('id', 0);
    if ($id <= 0) {
        jsonError('Missing markdown id.');
    }

    if ($action === 'review') {
        $reviewStatus = postValue('review_status');
        $issue = postValue('training_issue', 'none');
        if (!in_array($reviewStatus, ['pending', 'valid', 'invalid'], true)) {
            jsonError('Choose valid, not valid, or pending.');
        }
        if (!isset(MARKDOWN_TRAINING_ISSUES[$issue])) {
            jsonError('Unknown training issue.');
        }
        $stmt = $conn->prepare('UPDATE markdowns SET review_status = :status, training_issue = :issue, review_notes = :notes,
            reviewed_at = ' . ($reviewStatus === 'pending' ? 'NULL' : 'NOW()') . ' WHERE id = :id');
        $stmt->execute([':status' => $reviewStatus, ':issue' => $issue, ':notes' => postValue('review_notes'), ':id' => $id]);
        jsonResponse(['status' => 'success', 'message' => 'Review saved.']);
    }

    if ($action === 'delete') {
        $stmt = $conn->prepare('DELETE FROM markdowns WHERE id = :id');
        $stmt->execute([':id' => $id]);
        jsonResponse(['status' => 'success', 'message' => 'Markdown deleted.']);
    }

    jsonError('Unknown action.');
} catch (Throwable $e) {
    jsonError('Server error: ' . $e->getMessage(), 500);
}
