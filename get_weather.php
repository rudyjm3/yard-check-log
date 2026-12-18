<?php
// get_weather.php
// Server-side proxy for the dashboard weather card, so the RapidAPI key is
// not shipped to every browser. Configure the key in app_config.php
// (copy app_config.example.php). Responses are cached for 30 minutes.

header('Content-Type: application/json');
header('Cache-Control: no-store');

$configFile = __DIR__ . '/app_config.php';
$config = file_exists($configFile) ? require $configFile : [];
$apiKey = $config['weather_api_key'] ?? getenv('WEATHER_API_KEY');
$place = $config['weather_place_id'] ?? 'sevierville';

if (!$apiKey) {
    // 200 so an unconfigured install doesn't log a browser console error; the card just stays hidden
    echo json_encode(['status' => 'not_configured', 'message' => 'Weather is not configured. Add weather_api_key to app_config.php.']);
    exit;
}

$cacheFile = sys_get_temp_dir() . '/equipflow_weather_' . md5($place) . '.json';
if (file_exists($cacheFile) && time() - filemtime($cacheFile) < 1800) {
    readfile($cacheFile);
    exit;
}

$url = 'https://ai-weather-by-meteosource.p.rapidapi.com/daily?' . http_build_query([
    'place_id' => $place,
    'language' => 'en',
    'units' => 'us',
]);
$ch = curl_init($url);
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 10,
    CURLOPT_HTTPHEADER => [
        'x-rapidapi-key: ' . $apiKey,
        'x-rapidapi-host: ai-weather-by-meteosource.p.rapidapi.com',
    ],
]);
$body = curl_exec($ch);
$status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);

if ($body === false || $status !== 200) {
    http_response_code(502);
    echo json_encode(['status' => 'error', 'message' => 'Weather service unavailable.']);
    exit;
}

@file_put_contents($cacheFile, $body);
echo $body;
