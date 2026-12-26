<?php
/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * Statistiche.php v1.0.1 - statistiche di accesso a Santa's Race: raccolta di eventi anonimi in file giornalieri
 * (aperture, visitatori diversi con impronta che cambia ogni giorno, corse, piste, vetture, piloti, dispositivi)
 * e pagina riservata con accesso a email e password
 */

declare(strict_types=1);

final class Statistiche
{
    private const GIORNI_CONSERVATI = 400;
    private const MASSIMO_EVENTI_GIORNO = 400;
    private const TENTATIVI = 5;
    private const FINESTRA_TENTATIVI = 900;
    private const INATTIVITA = 7200;
    private const MODI = ['solo', 'pc', 'rete'];
    private const NOMI_PISTE = ['easy' => 'Easy Run', 'supersnow' => 'SuperSnow', 'starblade' => 'StarBlade', 'trialjump' => 'Trial Jump'];
    private const NOMI_VETTURE = ['noel' => 'Noel Express', 'cats' => "Cat's Express", 'blitzen' => 'Blitzen MX'];
    private const NOMI_PILOTI = ['lady' => 'Lady', 'berny' => 'Berny', 'redcat' => 'Redcat'];

    private static ?array $config = null;

    private static function config(): array
    {
        // configurazione scritta dall'installatore accanto a questa libreria
        if (self::$config === null) {
            date_default_timezone_set('Europe/Rome');
            $c = require __DIR__ . '/accesso.php';
            self::$config = is_array($c) ? $c : [];
        }
        return self::$config;
    }

    private static function percorsoCookie(): string
    {
        // cartella della pagina, cosi' il cookie vale solo per le statistiche ovunque siano installate
        $cartella = str_replace('\\', '/', dirname((string) ($_SERVER['SCRIPT_NAME'] ?? '/')));
        return rtrim($cartella, '/') . '/';
    }

    private static function sicura(): bool
    {
        // richiesta arrivata in HTTPS (nginx lo segnala con HTTPS=on)
        return !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
    }

    private static function cartella(): string
    {
        // dati giornalieri, fuori dalla cartella pubblicata
        return __DIR__ . '/dati';
    }

    private static function oggi(): string
    {
        // giorno locale italiano
        self::config();
        return date('Y-m-d');
    }

    private static function sale(string $giorno): string
    {
        // sale casuale del giorno: senza di lui le impronte non si possono ricalcolare, e il giorno dopo viene cancellato
        $f = self::cartella() . '/sale-' . $giorno;
        if (is_file($f)) { $s = (string) @file_get_contents($f); if (strlen($s) === 64) return $s; }
        $s = bin2hex(random_bytes(32));
        $t = $f . '.' . bin2hex(random_bytes(4));
        file_put_contents($t, $s);
        if (!@rename($t, $f)) @unlink($t);
        return (string) file_get_contents($f);
    }

    private static function impronta(string $giorno): string
    {
        // impronta del visitatore valida solo per oggi: indirizzo e browser non vengono mai salvati
        $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
        $ua = substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 300);
        return substr(hash_hmac('sha256', $ip . '|' . $ua, self::sale($giorno)), 0, 20);
    }

    private static function vuoto(): array
    {
        // struttura di un giorno
        return ['aperture' => 0, 'visitatori' => 0, 'impronte' => [], 'corse' => ['solo' => 0, 'pc' => 0, 'rete' => 0], 'gareRete' => 0,
                'piste' => [], 'vetture' => [], 'piloti' => [], 'dispositivi' => ['telefono' => 0, 'computer' => 0], 'cometa' => 0, 'limiti' => []];
    }

    private static function modifica(string $giorno, callable $cambia): void
    {
        // lettura e scrittura del giorno sotto blocco esclusivo
        $dir = self::cartella();
        $h = fopen("$dir/$giorno.json", 'c+');
        if (!$h) return;
        try {
            flock($h, LOCK_EX);
            $testo = stream_get_contents($h);
            $d = $testo ? json_decode($testo, true) : null;
            $d = is_array($d) ? array_replace_recursive(self::vuoto(), $d) : self::vuoto();
            $d = $cambia($d);
            ftruncate($h, 0);
            rewind($h);
            fwrite($h, json_encode($d, JSON_UNESCAPED_UNICODE));
            fflush($h);
        } finally {
            flock($h, LOCK_UN);
            fclose($h);
        }
    }

    private static function compatta(): void
    {
        // giorni passati: restano solo i numeri, impronte e sali cancellati; giorni troppo vecchi eliminati
        $dir = self::cartella();
        $oggi = self::oggi();
        foreach (glob("$dir/sale-*") ?: [] as $f) if (substr(basename($f), 5, 10) < $oggi) @unlink($f);
        $limite = date('Y-m-d', strtotime("-" . self::GIORNI_CONSERVATI . " days"));
        foreach (glob("$dir/????-??-??.json") ?: [] as $f) {
            $g = basename($f, '.json');
            if ($g >= $oggi) continue;
            if ($g < $limite) { @unlink($f); continue; }
            $testo = (string) @file_get_contents($f);
            if (strpos($testo, '"impronte":[]') !== false && strpos($testo, '"limiti":[]') !== false) continue;
            if (strpos($testo, '"impronte":{}') !== false && strpos($testo, '"limiti":{}') !== false) continue;
            self::modifica($g, function (array $d): array {
                $d['impronte'] = [];
                $d['limiti'] = [];
                return $d;
            });
        }
    }

    private static function chiave($v, array $ammesse): ?string
    {
        // solo chiavi conosciute (piste, vetture, piloti): niente testo libero nelle statistiche
        return is_string($v) && isset($ammesse[$v]) ? $v : null;
    }

    public static function evento(): void
    {
        // eventi del gioco: apertura e corsa; stessa origine, corpo piccolo, limite giornaliero per visitatore
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { http_response_code(405); return; }
        $origine = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
        $host = (string) ($_SERVER['HTTP_HOST'] ?? '');
        if ($origine !== '' && $origine !== (self::sicura() ? 'https://' : 'http://') . $host) { http_response_code(403); return; }
        $corpo = (string) file_get_contents('php://input', false, null, 0, 1025);
        if (strlen($corpo) > 1024) { http_response_code(413); return; }
        $e = json_decode($corpo, true, 4);
        if (!is_array($e) || !in_array($e['e'] ?? '', ['apertura', 'corsa'], true)) { http_response_code(400); return; }
        $giorno = self::oggi();
        $impronta = self::impronta($giorno);
        $nuovoGiorno = !is_file(self::cartella() . "/$giorno.json");
        self::modifica($giorno, function (array $d) use ($e, $impronta): array {
            $d['limiti'][$impronta] = ($d['limiti'][$impronta] ?? 0) + 1;
            if ($d['limiti'][$impronta] > self::MASSIMO_EVENTI_GIORNO) return $d;
            $tocco = !empty($e['tocco']);
            if ($e['e'] === 'apertura') {
                $d['aperture']++;
                if (!isset($d['impronte'][$impronta])) {
                    $d['impronte'][$impronta] = 1;
                    $d['visitatori']++;
                    $d['dispositivi'][$tocco ? 'telefono' : 'computer']++;
                }
                return $d;
            }
            if (!in_array($e['modo'] ?? '', self::MODI, true)) return $d;
            $modo = $e['modo'];
            $d['corse'][$modo]++;
            if ($modo === 'rete' && ($e['ruolo'] ?? '') === 'host') $d['gareRete']++;
            foreach (['pista' => ['piste', self::NOMI_PISTE], 'vettura' => ['vetture', self::NOMI_VETTURE], 'pilota' => ['piloti', self::NOMI_PILOTI]] as $campo => [$dove, $ammesse]) {
                $k = self::chiave($e[$campo] ?? null, $ammesse);
                if ($k !== null) $d[$dove][$k] = ($d[$dove][$k] ?? 0) + 1;
            }
            if (!empty($e['cometa'])) $d['cometa']++;
            return $d;
        });
        if ($nuovoGiorno) self::compatta();
        http_response_code(204);
    }

    private static function intestazioni(string $nonce): void
    {
        // pagina riservata: niente cache, niente cornici, solo risorse proprie
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: DENY');
        header('Referrer-Policy: same-origin');
        header("Content-Security-Policy: default-src 'none'; style-src 'nonce-$nonce'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
        header('Content-Type: text/html; charset=utf-8');
    }

    private static function sessione(): void
    {
        // cookie di sessione solo HTTPS, non leggibile dagli script, legato a questa cartella
        session_name('SANTASTAT');
        session_set_cookie_params(['lifetime' => 0, 'path' => self::percorsoCookie(), 'secure' => self::sicura(), 'httponly' => true, 'samesite' => 'Strict']);
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        session_start();
        if (!empty($_SESSION['dentro'])) {
            $impronta = hash('sha256', (string) ($_SERVER['HTTP_USER_AGENT'] ?? ''));
            if (($_SESSION['ua'] ?? '') !== $impronta || time() - (int) ($_SESSION['visto'] ?? 0) > self::INATTIVITA) { $_SESSION = []; session_regenerate_id(true); }
            else $_SESSION['visto'] = time();
        }
        if (empty($_SESSION['gettone'])) $_SESSION['gettone'] = bin2hex(random_bytes(24));
    }

    private static function tentativi(string $azione): bool
    {
        // tentativi di accesso sbagliati per indirizzo (impronta con chiave segreta), finestra di 15 minuti
        $f = self::cartella() . '/accessi.json';
        $chi = hash_hmac('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? ''), (string) (self::config()['chiave'] ?? 'x'));
        $h = fopen($f, 'c+');
        if (!$h) return true;
        flock($h, LOCK_EX);
        $d = json_decode((string) stream_get_contents($h), true);
        $d = is_array($d) ? $d : [];
        $ora = time();
        foreach ($d as $k => $v) $d[$k] = array_values(array_filter((array) $v, fn($t) => $ora - (int) $t < self::FINESTRA_TENTATIVI));
        $d = array_filter($d);
        $ok = count($d[$chi] ?? []) < self::TENTATIVI;
        if ($azione === 'sbagliato') $d[$chi][] = $ora;
        if ($azione === 'riuscito') unset($d[$chi]);
        ftruncate($h, 0); rewind($h); fwrite($h, json_encode($d)); fflush($h);
        flock($h, LOCK_UN); fclose($h);
        return $ok;
    }

    public static function pagina(): void
    {
        // accesso, uscita e cruscotto
        $nonce = base64_encode(random_bytes(16));
        self::intestazioni($nonce);
        self::sessione();
        $errore = '';
        if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
            $gettone = (string) ($_POST['gettone'] ?? '');
            if (!hash_equals((string) $_SESSION['gettone'], $gettone)) { $errore = 'Sessione scaduta: riprova.'; }
            elseif (($_POST['azione'] ?? '') === 'esci') {
                $_SESSION = [];
                session_regenerate_id(true);
                header('Location: ./', true, 303);
                return;
            } elseif (($_POST['azione'] ?? '') === 'entra') {
                $c = self::config();
                if (!self::tentativi('controlla')) $errore = 'Troppi tentativi: riprova tra qualche minuto.';
                else {
                    $email = strtolower(trim((string) ($_POST['email'] ?? '')));
                    $password = (string) ($_POST['password'] ?? '');
                    $giusta = hash_equals(strtolower((string) ($c['email'] ?? '')), $email) & password_verify($password, (string) ($c['hash'] ?? ''));
                    if ($giusta) {
                        self::tentativi('riuscito');
                        session_regenerate_id(true);
                        $_SESSION = ['dentro' => true, 'ua' => hash('sha256', (string) ($_SERVER['HTTP_USER_AGENT'] ?? '')), 'visto' => time(), 'gettone' => bin2hex(random_bytes(24))];
                        header('Location: ./', true, 303);
                        return;
                    }
                    self::tentativi('sbagliato');
                    usleep(random_int(700000, 1200000));
                    $errore = 'Email o password non corrette.';
                }
            }
        }
        if (empty($_SESSION['dentro'])) { echo self::paginaAccesso($nonce, $errore); return; }
        $giorni = (int) ($_GET['giorni'] ?? 30);
        if (!in_array($giorni, [7, 30, 90, 365], true)) $giorni = 30;
        self::compatta();
        echo self::cruscotto($nonce, $giorni);
    }

    private static function e($v): string
    {
        // testo sicuro nell'HTML
        return htmlspecialchars((string) $v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    private static function stile(string $nonce): string
    {
        // grafica del gioco: notte, oro e rosso, blocchi a griglia con bordi pieni
        return '<style nonce="' . self::e($nonce) . '">' . <<<'CSS'
:root{--notte:#0b1830;--notte2:#13264a;--oro:#ffd27a;--rosso:#c8261e;--neve:#f4f7ff;--verde:#2fa35a;--azzurro:#6fb5ff;--bordo:#05101f}
*{box-sizing:border-box}html{background:var(--notte);color:var(--neve);font:16px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
body{margin:0;min-height:100vh;background:radial-gradient(1200px 600px at 80% -10%,#24427a 0,transparent 60%),radial-gradient(900px 500px at -10% 110%,#3a1430 0,transparent 55%),var(--notte)}
.testa{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:22px clamp(14px,4vw,40px) 6px}
h1{margin:0;font:900 clamp(26px,5vw,46px)/1 system-ui,sans-serif;letter-spacing:-.02em;text-transform:uppercase}h1 b{color:var(--oro)}
.periodo{display:flex;gap:6px;flex-wrap:wrap}.periodo a,.esci button{display:inline-block;padding:9px 14px;border:3px solid var(--bordo);border-radius:10px;background:var(--notte2);color:var(--neve);text-decoration:none;font-weight:800;box-shadow:4px 4px 0 var(--bordo);cursor:pointer;font-size:14px}
.periodo a.attivo{background:var(--oro);color:#2a1606}.esci{margin:0}.esci button{background:var(--rosso)}
.griglia{display:grid;gap:14px;padding:14px clamp(14px,4vw,40px) 40px;grid-template-columns:repeat(2,1fr)}
.blocco{background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,.02));border:3px solid var(--bordo);border-radius:16px;box-shadow:6px 6px 0 var(--bordo);padding:16px 16px 14px;min-width:0}
.blocco h2{margin:0 0 8px;font:800 12px/1.1 system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:var(--oro)}
.numero{font:900 clamp(34px,7vw,64px)/1 system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:-.03em}
.sotto{margin-top:6px;font-size:13px;opacity:.8}.largo{grid-column:1/-1}.vivo .numero{color:#9dffb0}.spento .numero{color:#ff9f8f}
.legenda{display:flex;gap:14px;flex-wrap:wrap;font-size:13px;margin-bottom:6px}.legenda i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-1px}
.l1{background:var(--oro)}.l2{background:var(--azzurro)}.l3{background:var(--verde)}.l4{background:var(--rosso)}
svg{display:block;width:100%;height:auto}svg text{fill:var(--neve);font:600 11px system-ui,sans-serif}svg .debole{fill:rgba(244,247,255,.55)}
.nota{grid-column:1/-1;font-size:12.5px;opacity:.75;line-height:1.5}
.accesso{min-height:100vh;display:grid;place-items:center;padding:20px}.accesso form{width:min(420px,100%);display:grid;gap:12px}
.accesso label{display:grid;gap:6px;font-weight:700;font-size:14px}.accesso input{font:inherit;padding:12px 14px;border:3px solid var(--bordo);border-radius:10px;background:#f7f9ff;color:#0b1830}
.accesso button{font:900 18px/1 system-ui,sans-serif;padding:14px;border:3px solid var(--bordo);border-radius:12px;background:var(--oro);color:#2a1606;box-shadow:5px 5px 0 var(--bordo);cursor:pointer;text-transform:uppercase}
.errore{background:var(--rosso);border:3px solid var(--bordo);border-radius:10px;padding:10px 12px;font-weight:700}
.mezzo{grid-column:1/-1}
@media(max-width:759px){.grafico text{font-size:24px}.classifica text{font-size:14px}}
@media(min-width:760px){.griglia{grid-template-columns:repeat(4,1fr)}.mezzo{grid-column:span 2}}
@media(min-width:1200px){.terzo{grid-column:span 2}}
CSS . '</style>';
    }

    private static function paginaAccesso(string $nonce, string $errore): string
    {
        // modulo di accesso
        $g = self::e($_SESSION['gettone']);
        $err = $errore !== '' ? '<p class="errore" role="alert">' . self::e($errore) . '</p>' : '';
        return '<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Santa\'s Race · Statistiche</title>'
            . self::stile($nonce) . '</head><body><main class="accesso"><form method="post" class="blocco" autocomplete="on">'
            . '<h1><b>Santa\'s Race</b><br>Statistiche</h1>' . $err
            . '<label>Email<input type="email" name="email" required autocomplete="username" maxlength="120"></label>'
            . '<label>Password<input type="password" name="password" required autocomplete="current-password" maxlength="200"></label>'
            . '<input type="hidden" name="gettone" value="' . $g . '"><input type="hidden" name="azione" value="entra">'
            . '<button type="submit">Entra</button></form></main></body></html>';
    }

    private static function giorni(int $quanti): array
    {
        // ultimi giorni, dal piu' vecchio a oggi
        $fuori = [];
        $dir = self::cartella();
        for ($i = $quanti - 1; $i >= 0; $i--) {
            $g = date('Y-m-d', strtotime("-$i days"));
            $testo = @file_get_contents("$dir/$g.json");
            $d = $testo ? json_decode($testo, true) : null;
            $fuori[$g] = is_array($d) ? array_replace_recursive(self::vuoto(), $d) : self::vuoto();
        }
        return $fuori;
    }

    private static function totali(array $giorni): array
    {
        // somma di un periodo
        $t = self::vuoto();
        foreach ($giorni as $d) {
            $t['aperture'] += $d['aperture']; $t['visitatori'] += $d['visitatori']; $t['gareRete'] += $d['gareRete']; $t['cometa'] += $d['cometa'];
            foreach (['corse', 'dispositivi'] as $k) foreach ($d[$k] as $x => $n) $t[$k][$x] = ($t[$k][$x] ?? 0) + (int) $n;
            foreach (['piste', 'vetture', 'piloti'] as $k) foreach ($d[$k] as $x => $n) $t[$k][$x] = ($t[$k][$x] ?? 0) + (int) $n;
        }
        return $t;
    }

    private static function statoRete(): ?array
    {
        // file scritto dal server delle gare ogni 5 secondi
        $f = (string) (self::config()['stato'] ?? '');
        if ($f === '' || !@is_readable($f)) return null;
        $d = json_decode((string) @file_get_contents($f), true);
        if (!is_array($d) || time() - (int) ($d['aggiornato'] ?? 0) > 30) return null;
        return $d;
    }

    private static function numero(int $n): string
    {
        // migliaia col punto
        return number_format($n, 0, ',', '.');
    }

    private static function barreGiorni(array $giorni): string
    {
        // aperture e visitatori per giorno, barre affiancate in SVG
        $n = count($giorni);
        $W = 900; $H = 236; $basso = 196; $alto = 14;
        $max = 1;
        foreach ($giorni as $d) $max = max($max, $d['aperture'], $d['visitatori']);
        $sx = 40; $passo = ($W - $sx) / $n; $larga = max(1.5, $passo * 0.36);
        $s = '<svg class="grafico" viewBox="0 0 ' . $W . ' ' . $H . '" role="img" aria-label="Aperture e visitatori per giorno">';
        foreach ([0.25, 0.5, 0.75, 1] as $q) {
            $y = round($basso - ($basso - $alto) * $q, 1);
            $s .= '<line x1="0" x2="' . $W . '" y1="' . $y . '" y2="' . $y . '" stroke="rgba(255,255,255,.08)"/><text class="debole" x="2" y="' . ($y - 3) . '">' . self::numero((int) round($max * $q)) . '</text>';
        }
        $i = 0;
        $ogni = max(1, (int) ceil($n / 10));
        foreach ($giorni as $g => $d) {
            $x = $sx + $i * $passo + $passo * 0.12;
            foreach ([['aperture', '#ffd27a', 0], ['visitatori', '#6fb5ff', $larga]] as [$k, $col, $dx]) {
                $h = ($basso - $alto) * $d[$k] / $max;
                $s .= '<rect x="' . round($x + $dx, 1) . '" y="' . round($basso - $h, 1) . '" width="' . round($larga, 1) . '" height="' . round(max(0, $h), 1) . '" rx="2" fill="' . $col . '"><title>' . self::e($g . ' · ' . $k . ': ' . $d[$k]) . '</title></rect>';
            }
            if (($i % $ogni === 0 && $n - 1 - $i >= $ogni * 0.7) || $i === $n - 1) $s .= self::data($g, $x + $passo * 0.38, $basso + 20, $i === 0 ? 'start' : ($i === $n - 1 ? 'end' : 'middle'));
            $i++;
        }
        return $s . '</svg>';
    }

    private static function data(string $giorno, float $x, float $y, string $ancora): string
    {
        // etichetta della data sotto la barra; prima e ultima allineate al bordo per non uscire dal grafico
        return '<text class="debole" x="' . round($x, 1) . '" y="' . $y . '" text-anchor="' . $ancora . '">' . self::e(date('d/m', strtotime($giorno))) . '</text>';
    }

    private static function barreCorse(array $giorni): string
    {
        // corse per giorno impilate per modalita'
        $n = count($giorni);
        $W = 900; $H = 216; $basso = 180; $alto = 34;
        $max = 1;
        foreach ($giorni as $d) $max = max($max, array_sum($d['corse']));
        $passo = $W / $n; $larga = max(2, $passo * 0.7);
        $s = '<svg class="grafico" viewBox="0 0 ' . $W . ' ' . $H . '" role="img" aria-label="Corse per giorno">';
        $i = 0;
        $ogni = max(1, (int) ceil($n / 10));
        foreach ($giorni as $g => $d) {
            $x = $i * $passo + ($passo - $larga) / 2;
            $y = $basso;
            foreach ([['solo', '#ffd27a'], ['pc', '#2fa35a'], ['rete', '#c8261e']] as [$k, $col]) {
                $h = ($basso - $alto) * $d['corse'][$k] / $max;
                if ($h <= 0) continue;
                $y -= $h;
                $s .= '<rect x="' . round($x, 1) . '" y="' . round($y, 1) . '" width="' . round($larga, 1) . '" height="' . round($h, 1) . '" fill="' . $col . '"><title>' . self::e($g . ' · ' . $k . ': ' . $d['corse'][$k]) . '</title></rect>';
            }
            if (($i % $ogni === 0 && $n - 1 - $i >= $ogni * 0.7) || $i === $n - 1) $s .= self::data($g, $i === 0 ? $x : $x + $larga / 2, $basso + 20, $i === 0 ? 'start' : ($i === $n - 1 ? 'end' : 'middle'));
            $i++;
        }
        return $s . '<text class="debole" x="' . ($W - 4) . '" y="20" text-anchor="end">massimo ' . self::numero($max) . ' al giorno</text></svg>';
    }

    private static function classifica(array $voci, array $nomi, string $colore): string
    {
        // barre orizzontali con quota percentuale
        arsort($voci);
        $tot = max(1, array_sum($voci));
        $righe = [];
        foreach ($nomi as $k => $nome) if (!isset($voci[$k])) $voci[$k] = 0;
        $H = 36 * count($voci) + 6; $W = 420;
        $s = '<svg class="classifica" viewBox="0 0 ' . $W . ' ' . $H . '" role="img">';
        $y = 4;
        foreach ($voci as $k => $n) {
            $quota = $n / $tot;
            $s .= '<text x="0" y="' . ($y + 13) . '">' . self::e($nomi[$k] ?? $k) . '</text>'
                . '<text x="' . $W . '" y="' . ($y + 13) . '" text-anchor="end">' . self::numero((int) $n) . ' · ' . round($quota * 100) . '%</text>'
                . '<rect x="0" y="' . ($y + 18) . '" width="' . $W . '" height="8" rx="4" fill="rgba(255,255,255,.1)"/>'
                . '<rect x="0" y="' . ($y + 18) . '" width="' . round($W * $quota, 1) . '" height="8" rx="4" fill="' . $colore . '"/>';
            $y += 36;
        }
        return $s . '</svg>';
    }

    private static function cruscotto(string $nonce, int $quanti): string
    {
        // pagina delle statistiche
        $giorni = self::giorni($quanti);
        $t = self::totali($giorni);
        $oggi = end($giorni);
        $sempre = self::totali(self::giorni(self::GIORNI_CONSERVATI));
        $rete = self::statoRete();
        $corse = array_sum($t['corse']);
        $periodo = '';
        foreach ([7 => '7 giorni', 30 => '30 giorni', 90 => '90 giorni', 365 => '1 anno'] as $g => $et) $periodo .= '<a href="?giorni=' . $g . '"' . ($g === $quanti ? ' class="attivo" aria-current="page"' : '') . '>' . $et . '</a>';
        $vivo = $rete ? '<section class="blocco vivo"><h2>In gioco adesso</h2><div class="numero">' . (int) $rete['collegati'] . '</div><div class="sotto">' . (int) $rete['partite'] . ' gare in rete in corso · ' . (int) $rete['disponibili'] . ' accettano sfide</div></section>'
                      : '<section class="blocco spento"><h2>In gioco adesso</h2><div class="numero">–</div><div class="sotto">server delle gare in rete non raggiungibile</div></section>';
        $g = self::e($_SESSION['gettone']);
        $quota = fn(int $a, int $b) => $b > 0 ? round($a * 100 / $b) . '%' : '–';
        return '<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Santa\'s Race · Statistiche</title>'
            . self::stile($nonce) . '</head><body>'
            . '<header class="testa"><h1><b>Santa\'s Race</b> statistiche</h1><nav class="periodo" aria-label="Periodo">' . $periodo . '</nav>'
            . '<form method="post" class="esci"><input type="hidden" name="gettone" value="' . $g . '"><input type="hidden" name="azione" value="esci"><button type="submit">Esci</button></form></header>'
            . '<main class="griglia">'
            . $vivo
            . '<section class="blocco"><h2>Aperture oggi</h2><div class="numero">' . self::numero($oggi['aperture']) . '</div><div class="sotto">' . self::numero($oggi['visitatori']) . ' visitatori diversi</div></section>'
            . '<section class="blocco"><h2>Corse oggi</h2><div class="numero">' . self::numero(array_sum($oggi['corse'])) . '</div><div class="sotto">' . (int) $oggi['corse']['pc'] . ' contro il PC · ' . (int) $oggi['gareRete'] . ' gare in rete</div></section>'
            . '<section class="blocco"><h2>Da sempre</h2><div class="numero">' . self::numero($sempre['aperture']) . '</div><div class="sotto">aperture · ' . self::numero(array_sum($sempre['corse'])) . ' corse</div></section>'
            . '<section class="blocco largo"><h2>Aperture e visitatori · ultimi ' . $quanti . ' giorni</h2><div class="legenda"><span><i class="l1"></i>Aperture ' . self::numero($t['aperture']) . '</span><span><i class="l2"></i>Visitatori diversi ' . self::numero($t['visitatori']) . '</span></div>' . self::barreGiorni($giorni) . '</section>'
            . '<section class="blocco largo"><h2>Corse · ultimi ' . $quanti . ' giorni</h2><div class="legenda"><span><i class="l1"></i>Da solo ' . self::numero($t['corse']['solo']) . '</span><span><i class="l3"></i>Contro il PC ' . self::numero($t['corse']['pc']) . '</span><span><i class="l4"></i>In rete ' . self::numero($t['corse']['rete']) . ' (' . self::numero($t['gareRete']) . ' gare)</span><span>Con la cometa ' . $quota($t['cometa'], $t['corse']['pc'] + $t['corse']['rete']) . ' delle gare</span></div>' . self::barreCorse($giorni) . '</section>'
            . '<section class="blocco mezzo"><h2>Piste scelte</h2>' . self::classifica($t['piste'], self::NOMI_PISTE, '#ffd27a') . '</section>'
            . '<section class="blocco mezzo"><h2>Vetture</h2>' . self::classifica($t['vetture'], self::NOMI_VETTURE, '#6fb5ff') . '</section>'
            . '<section class="blocco mezzo"><h2>Piloti</h2>' . self::classifica($t['piloti'], self::NOMI_PILOTI, '#2fa35a') . '</section>'
            . '<section class="blocco mezzo"><h2>Dispositivi (visitatori)</h2>' . self::classifica($t['dispositivi'], ['telefono' => 'Telefono o tablet', 'computer' => 'Computer'], '#c8261e') . '</section>'
            . '<p class="nota">Conteggi anonimi. Un "visitatore diverso" è un\'impronta ricavata da indirizzo e browser con un sale che cambia ogni giorno: indirizzi e impronte non vengono salvati, il giorno dopo restano solo i numeri. Le corse sono contate al via; ogni gara in rete conta una volta in "gare" e due volte nelle corse in rete (una per giocatore). Dati conservati ' . self::GIORNI_CONSERVATI . ' giorni.</p>'
            . '</main></body></html>';
    }
}
