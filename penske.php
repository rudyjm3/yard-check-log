<?php
// penske.php
// GET  ?status=pending|confirmed|all&limit=50  -> list Penske hiker submissions
// POST action=create   -> new hiker drop-off / pick-up (from penske_form.html or the app)
// POST action=confirm  -> associate confirms a submission (id, confirmed_by)
// POST action=delete   -> remove a submission (id)

require_once __DIR__ . '/ops_schema.php';

try {
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        $status = $_GET['status'] ?? 'all';
        $limit = max(1, min(200, (int) ($_GET['limit'] ?? 50)));
        $where = '';
        $params = [];
        if (in_array($status, ['pending', 'confirmed'], true)) {
            $where = 'WHERE status = :status';
            $params[':status'] = $status;
        }
        $stmt = $conn->prepare("SELECT * FROM penske_transactions $where
            ORDER BY (status = 'pending') DESC, transaction_date DESC, transaction_time DESC LIMIT $limit");
        $stmt->execute($params);
        $pending = (int) $conn->query("SELECT COUNT(*) FROM penske_transactions WHERE status = 'pending'")->fetchColumn();
        jsonResponse(['status' => 'success', 'pending_count' => $pending, 'transactions' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
    }

    $action = postValue('action', 'create');

    if ($action === 'create') {
        $type = postValue('transaction_type');
        $date = postValue('date');
        $time = postValue('time');
        $hiker = postValue('hiker_name');
        $truck = postValue('truck_number');
        if (!in_array($type, ['dropoff', 'pickup'], true)) {
            jsonError('Please choose drop-off or pick-up.');
        }
        if (!isValidDate($date) || !$time || !$hiker || !$truck) {
            jsonError('Date, time, hiker name and truck number are required.');
        }
        $odometer = postValue('odometer_reading');
        $stmt = $conn->prepare("INSERT INTO penske_transactions
            (transaction_type, transaction_date, transaction_time, hiker_name, truck_number, odometer_reading, fuel_level, towing_number, notes)
            VALUES (:type, :date, :time, :hiker, :truck, :odometer, :fuel, :towing, :notes)");
        $stmt->execute([
            ':type' => $type,
            ':date' => $date,
            ':time' => $time,
            ':hiker' => $hiker,
            ':truck' => $truck,
            ':odometer' => $odometer !== null && ctype_digit((string) $odometer) ? (int) $odometer : null,
            ':fuel' => postValue('fuel_level'),
            ':towing' => postValue('towing_number'),
            ':notes' => postValue('notes'),
        ]);
        jsonResponse(['status' => 'success', 'message' => 'Thanks! Your Penske ' . ($type === 'pickup' ? 'pick-up' : 'drop-off') . ' was submitted for store confirmation.', 'id' => (int) $conn->lastInsertId()]);
    }

    $id = (int) postValue('id', 0);
    if ($id <= 0) {
        jsonError('Missing submission id.');
    }

    if ($action === 'confirm') {
        $by = postValue('confirmed_by');
        if (!$by) {
            jsonError('Enter the name of the associate confirming.');
        }
        $stmt = $conn->prepare("UPDATE penske_transactions SET status = 'confirmed', confirmed_by = :by, confirmed_at = NOW() WHERE id = :id");
        $stmt->execute([':by' => $by, ':id' => $id]);
        jsonResponse(['status' => 'success', 'message' => 'Penske submission confirmed.']);
    }

    if ($action === 'delete') {
        $stmt = $conn->prepare('DELETE FROM penske_transactions WHERE id = :id');
        $stmt->execute([':id' => $id]);
        jsonResponse(['status' => 'success', 'message' => 'Penske submission deleted.']);
    }

    jsonError('Unknown action.');
} catch (Throwable $e) {
    jsonError('Server error: ' . $e->getMessage(), 500);
}
