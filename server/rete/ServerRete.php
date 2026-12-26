<?php
/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * ServerRete.php v1.1 - server WebSocket di Santa's Race per le gare uno contro uno:
 * nomi generati dal gioco, giocatori disponibili, sfide con risposta entro 5 secondi, avvio sincronizzato,
 * inoltro degli stati di guida, cometa condivisa e prese dei pacchi arbitrate;
 * stato per la pagina delle statistiche (collegati, disponibili, partite) e motivo dei rifiuti nel giornale
 */

declare(strict_types=1);

final class ServerRete
{
    private const NOMI = [
        ['Renna', 'f'], ['Pinguino', 'm'], ['Folletto', 'm'], ['Slitta', 'f'], ['Stella', 'f'], ['Fiocco', 'm'],
        ['Orso', 'm'], ['Volpe', 'f'], ['Gufo', 'm'], ['Lepre', 'f'], ['Abete', 'm'], ['Cometa', 'f'],
        ['Pupazzo', 'm'], ['Campanella', 'f'], ['Biscotto', 'm'], ['Lucina', 'f'], ['Tricheco', 'm'], ['Civetta', 'f']
    ];
    private const AGGETTIVI = [
        ['Turbo', 'Turbo'], ['Svelto', 'Svelta'], ['Rombante', 'Rombante'], ['Volante', 'Volante'], ['Furbo', 'Furba'],
        ['Lampo', 'Lampo'], ['Ghiacciato', 'Ghiacciata'], ['Dorato', 'Dorata'], ['Scatenato', 'Scatenata'],
        ['Spericolato', 'Spericolata'], ['Felice', 'Felice'], ['Tonante', 'Tonante'], ['Sfrecciante', 'Sfrecciante'],
        ['Coraggioso', 'Coraggiosa'], ['Birbante', 'Birbante'], ['Scintillante', 'Scintillante']
    ];
    private const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
    private const MASSIMO_TRAMA = 65536;
    private const MASSIMO_CLIENT = 400;
    private const MASSIMO_PER_IP = 8;
    private const SECONDI_INVITO = 5.0;
    private const MARGINE_INVITO = 1.5;
    private const SECONDI_PREPARAZIONE = 75.0;
    private const SILENZIO_MASSIMO = 65.0;

    private $ascolto = null;
    private array $client = [];
    private array $pubblici = [];
    private array $inviti = [];
    private array $partite = [];
    private array $origini;
    private string $indirizzo;
    private float $ultimoControllo = 0.0;
    private string $fileStato;
    private float $ultimoStato = 0.0;
    private array $rifiuti = [];

    public function __construct(string $indirizzo, array $origini, string $fileStato = '')
    {
        // indirizzo di ascolto (solo locale, davanti c'e' nginx), origini delle pagine ammesse, file di stato per le statistiche
        $this->indirizzo = $indirizzo;
        $this->origini = array_values(array_filter(array_map('trim', $origini)));
        $this->fileStato = $fileStato;
    }

    public function avvia(): void
    {
        // ciclo unico non bloccante: accetta, legge, scrive, controlla le scadenze
        $this->ascolto = @stream_socket_server('tcp://' . $this->indirizzo, $codice, $errore);
        if (!$this->ascolto) {
            fwrite(STDERR, "ascolto non riuscito su {$this->indirizzo}: $errore\n");
            exit(1);
        }
        stream_set_blocking($this->ascolto, false);
        $this->registro("in ascolto su {$this->indirizzo}");
        while (true) {
            $leggi = [$this->ascolto];
            $scrivi = [];
            foreach ($this->client as $c) {
                $leggi[] = $c['sock'];
                if ($c['uscita'] !== '') $scrivi[] = $c['sock'];
            }
            $niente = null;
            $pronti = @stream_select($leggi, $scrivi, $niente, 0, 200000);
            if ($pronti === false) { usleep(20000); continue; }
            foreach ($leggi as $s) {
                if ($s === $this->ascolto) $this->accetta();
                else $this->leggi(get_resource_id($s));
            }
            foreach ($scrivi as $s) {
                $k = get_resource_id($s);
                if (isset($this->client[$k])) $this->svuota($k);
            }
            $ora = microtime(true);
            if ($ora - $this->ultimoControllo > 0.25) { $this->ultimoControllo = $ora; $this->scadenze($ora); }
            if ($ora - $this->ultimoStato > 5.0) { $this->ultimoStato = $ora; $this->scriviStato(); $this->riassumiRifiuti(false); }
        }
    }

    private function registro(string $testo): void
    {
        // righe per il giornale di systemd, senza dati personali
        fwrite(STDOUT, date('Y-m-d H:i:s') . ' ' . $testo . "\n");
    }

    private function scriviStato(): void
    {
        // conteggi anonimi per la pagina delle statistiche, scritti in modo atomico
        if ($this->fileStato === '') return;
        $collegati = 0; $disponibili = 0;
        foreach ($this->client as $c) {
            if (!$c['stretta'] || $c['nome'] === null) continue;
            $collegati++;
            if ($c['accetta'] && $c['partita'] === null && $c['stato'] !== 'rete') $disponibili++;
        }
        $dati = json_encode(['aggiornato' => time(), 'collegati' => $collegati, 'disponibili' => $disponibili, 'partite' => count($this->partite)]);
        $provvisorio = $this->fileStato . '.tmp';
        if (@file_put_contents($provvisorio, $dati) !== false) @rename($provvisorio, $this->fileStato);
    }

    private function rifiuta(string $motivo, string $dettaglio = ''): void
    {
        // rifiuti contati per motivo e riassunti nel giornale al massimo ogni 30 secondi, senza indirizzi IP
        $chiave = $motivo . ($dettaglio !== '' ? ' (' . substr(preg_replace('/[^\x20-\x7e]/', '?', $dettaglio), 0, 80) . ')' : '');
        $this->rifiuti[$chiave] = ($this->rifiuti[$chiave] ?? 0) + 1;
        $this->riassumiRifiuti(false);
    }

    private function riassumiRifiuti(bool $subito): void
    {
        // una riga per motivo con il numero di rifiuti dall'ultima volta
        static $ultimo = 0.0;
        if (!$this->rifiuti || (!$subito && microtime(true) - $ultimo < 30.0)) return;
        $ultimo = microtime(true);
        foreach ($this->rifiuti as $motivo => $n) $this->registro("connessioni rifiutate: $motivo x$n");
        $this->rifiuti = [];
    }

    private function accetta(): void
    {
        // nuova connessione TCP: la stretta di mano WebSocket arriva dopo
        $s = @stream_socket_accept($this->ascolto, 0, $remoto);
        if (!$s) return;
        if (count($this->client) >= self::MASSIMO_CLIENT) { @fclose($s); $this->rifiuta('limite di connessioni raggiunto'); return; }
        stream_set_blocking($s, false);
        $k = get_resource_id($s);
        $this->client[$k] = [
            'sock' => $s, 'buf' => '', 'uscita' => '', 'stretta' => false, 'ip' => (string) $remoto,
            'id' => bin2hex(random_bytes(6)), 'nome' => null, 'stato' => 'cartello', 'accetta' => false,
            'info' => ['pista' => 'easy', 'vettura' => 'noel', 'pilota' => 'lady', 'giri' => 3, 'cometa' => true],
            'partita' => null, 'visto' => microtime(true), 'gettoni' => 120.0, 'tGettoni' => microtime(true),
            'scartati' => 0, 'frammento' => '', 'chiusura' => false
        ];
        $this->pubblici[$this->client[$k]['id']] = $k;
    }

    private function leggi(int $k): void
    {
        // dati in arrivo: stretta di mano o trame WebSocket
        if (!isset($this->client[$k])) return;
        $dati = @fread($this->client[$k]['sock'], 65536);
        if ($dati === '' || $dati === false) {
            if (feof($this->client[$k]['sock'])) $this->chiudi($k);
            return;
        }
        $this->client[$k]['buf'] .= $dati;
        if (strlen($this->client[$k]['buf']) > self::MASSIMO_TRAMA * 2) { $this->chiudi($k); return; }
        if (!$this->client[$k]['stretta']) { $this->stretta($k); if (!isset($this->client[$k]) || !$this->client[$k]['stretta']) return; }
        $this->trame($k);
    }

    private function stretta(int $k): void
    {
        // richiesta HTTP di upgrade: versione, chiave, origine ammessa, limite per indirizzo
        $buf = $this->client[$k]['buf'];
        $fine = strpos($buf, "\r\n\r\n");
        if ($fine === false) { if (strlen($buf) > 8192) $this->chiudi($k); return; }
        $righe = explode("\r\n", substr($buf, 0, $fine));
        $this->client[$k]['buf'] = substr($buf, $fine + 4);
        $prima = array_shift($righe);
        $intestazioni = [];
        foreach ($righe as $r) {
            $p = strpos($r, ':');
            if ($p !== false) $intestazioni[strtolower(trim(substr($r, 0, $p)))] = trim(substr($r, $p + 1));
        }
        $chiave = $intestazioni['sec-websocket-key'] ?? '';
        $buona = str_starts_with((string) $prima, 'GET ')
            && stripos($intestazioni['upgrade'] ?? '', 'websocket') !== false
            && ($intestazioni['sec-websocket-version'] ?? '') === '13'
            && strlen(base64_decode($chiave, true) ?: '') === 16;
        $origine = $intestazioni['origin'] ?? '';
        if (!$buona) $this->rifiuta('richiesta non WebSocket o incompleta');
        elseif ($this->origini !== ['*'] && !in_array($origine, $this->origini, true)) { $buona = false; $this->rifiuta('origine non ammessa', $origine === '' ? 'assente' : $origine); }
        if (!$buona) {
            $this->client[$k]['uscita'] = "HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";
            $this->svuota($k);
            $this->chiudi($k);
            return;
        }
        $ip = $intestazioni['x-real-ip'] ?? $this->client[$k]['ip'];
        $this->client[$k]['ip'] = substr(preg_replace('/[^0-9a-fA-F:.]/', '', $ip), 0, 45);
        $stessi = 0;
        foreach ($this->client as $c) if ($c['stretta'] && $c['ip'] === $this->client[$k]['ip']) $stessi++;
        if ($stessi >= self::MASSIMO_PER_IP) {
            $this->rifiuta('troppe connessioni dallo stesso indirizzo');
            $this->client[$k]['uscita'] = "HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";
            $this->svuota($k);
            $this->chiudi($k);
            return;
        }
        $accetta = base64_encode(sha1($chiave . self::GUID, true));
        $this->client[$k]['uscita'] .= "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: $accetta\r\n\r\n";
        $this->client[$k]['stretta'] = true;
        $this->svuota($k);
    }

    private function trame(int $k): void
    {
        // decodifica delle trame del client (sempre mascherate), frammenti, ping e chiusura
        while (isset($this->client[$k])) {
            $buf = $this->client[$k]['buf'];
            if (strlen($buf) < 2) return;
            $b1 = ord($buf[0]);
            $b2 = ord($buf[1]);
            $fin = ($b1 & 0x80) !== 0;
            $op = $b1 & 0x0f;
            if (($b2 & 0x80) === 0) { $this->chiudi($k); return; }
            $lung = $b2 & 0x7f;
            $pos = 2;
            if ($lung === 126) {
                if (strlen($buf) < 4) return;
                $lung = unpack('n', substr($buf, 2, 2))[1];
                $pos = 4;
            } elseif ($lung === 127) {
                if (strlen($buf) < 10) return;
                $lung = unpack('J', substr($buf, 2, 8))[1];
                $pos = 10;
            }
            if ($lung > self::MASSIMO_TRAMA) { $this->chiudi($k); return; }
            if (strlen($buf) < $pos + 4 + $lung) return;
            $maschera = substr($buf, $pos, 4);
            $dati = substr($buf, $pos + 4, $lung);
            $this->client[$k]['buf'] = substr($buf, $pos + 4 + $lung);
            if ($lung > 0) $dati = $dati ^ substr(str_repeat($maschera, intdiv($lung + 3, 4)), 0, $lung);
            $this->client[$k]['visto'] = microtime(true);
            if ($op === 0x8) { $this->invia($k, '', 0x8); $this->svuota($k); $this->chiudi($k); return; }
            if ($op === 0x9) { $this->invia($k, $dati, 0xA); continue; }
            if ($op === 0xA) continue;
            if ($op === 0x1) $this->client[$k]['frammento'] = $dati;
            elseif ($op === 0x0) $this->client[$k]['frammento'] .= $dati;
            else { $this->chiudi($k); return; }
            if (strlen($this->client[$k]['frammento']) > self::MASSIMO_TRAMA) { $this->chiudi($k); return; }
            if ($fin) {
                $testo = $this->client[$k]['frammento'];
                $this->client[$k]['frammento'] = '';
                $this->messaggio($k, $testo);
            }
        }
    }

    private function invia(int $k, string $dati, int $op = 0x1): void
    {
        // trama del server verso il client (mai mascherata)
        if (!isset($this->client[$k]) || !$this->client[$k]['stretta']) return;
        $l = strlen($dati);
        if ($l < 126) $testa = chr(0x80 | $op) . chr($l);
        elseif ($l < 65536) $testa = chr(0x80 | $op) . chr(126) . pack('n', $l);
        else $testa = chr(0x80 | $op) . chr(127) . pack('J', $l);
        $this->client[$k]['uscita'] .= $testa . $dati;
        if (strlen($this->client[$k]['uscita']) > 1048576) { $this->chiudi($k); return; }
    }

    private function json(int $k, array $messaggio): void
    {
        // messaggio JSON
        $this->invia($k, json_encode($messaggio, JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION));
    }

    private function svuota(int $k): void
    {
        // scrittura non bloccante di quanto resta in uscita
        if (!isset($this->client[$k]) || $this->client[$k]['uscita'] === '') return;
        $scritti = @fwrite($this->client[$k]['sock'], $this->client[$k]['uscita']);
        if ($scritti === false) { $this->chiudi($k); return; }
        $this->client[$k]['uscita'] = (string) substr($this->client[$k]['uscita'], $scritti);
    }

    private function chiudi(int $k): void
    {
        // fine connessione: inviti annullati, partita chiusa per l'altro giocatore
        if (!isset($this->client[$k]) || $this->client[$k]['chiusura']) return;
        $this->client[$k]['chiusura'] = true;
        foreach ($this->inviti as $i => $inv) {
            if ($inv['da'] === $k || $inv['a'] === $k) {
                unset($this->inviti[$i]);
                if ($inv['da'] === $k) $this->json($inv['a'], ['t' => 'invitoChiuso', 'invito' => $i]);
                else $this->json($inv['da'], ['t' => 'rifiutata', 'motivo' => 'uscito', 'nome' => $this->client[$k]['nome']]);
            }
        }
        if ($this->client[$k]['partita'] !== null) $this->chiudiPartita($this->client[$k]['partita'], $k);
        unset($this->pubblici[$this->client[$k]['id']]);
        @fclose($this->client[$k]['sock']);
        unset($this->client[$k]);
    }

    private function gettone(int $k): bool
    {
        // limite di frequenza: 60 messaggi al secondo con riserva di 120
        $ora = microtime(true);
        $c = &$this->client[$k];
        $c['gettoni'] = min(120.0, $c['gettoni'] + ($ora - $c['tGettoni']) * 60.0);
        $c['tGettoni'] = $ora;
        if ($c['gettoni'] < 1.0) {
            $c['scartati']++;
            return false;
        }
        $c['gettoni'] -= 1.0;
        return true;
    }

    private function generaNome(): string
    {
        // nome nuovo e libero: nome natalizio, aggettivo concordato, numero
        for ($i = 0; $i < 60; $i++) {
            [$n, $g] = self::NOMI[random_int(0, count(self::NOMI) - 1)];
            $a = self::AGGETTIVI[random_int(0, count(self::AGGETTIVI) - 1)][$g === 'f' ? 1 : 0];
            $nome = $n . ' ' . $a . ' ' . random_int(10, 99);
            if (!$this->nomeInUso($nome)) return $nome;
        }
        return 'Folletto Turbo ' . random_int(10, 99);
    }

    private function nomeValido(string $nome): bool
    {
        // solo nomi che il gioco stesso puo' generare
        if (!preg_match('/^([A-Za-z]+) ([A-Za-z]+) ([1-9][0-9])$/', $nome, $m)) return false;
        foreach (self::NOMI as [$n, $g]) {
            if ($n !== $m[1]) continue;
            foreach (self::AGGETTIVI as $a) if ($a[$g === 'f' ? 1 : 0] === $m[2]) return true;
        }
        return false;
    }

    private function nomeInUso(string $nome, ?int $escluso = null): bool
    {
        // un nome per volta
        foreach ($this->client as $k => $c) if ($k !== $escluso && $c['nome'] === $nome) return true;
        return false;
    }

    private function parola($v, string $base): string
    {
        // chiavi di pista, vettura e pilota: minuscole brevi
        return is_string($v) && preg_match('/^[a-z0-9_]{1,24}$/', $v) ? $v : $base;
    }

    private function numeri($v, int $massimo): ?array
    {
        // lista di numeri finiti, lunghezza limitata
        if (!is_array($v) || count($v) > $massimo || !array_is_list($v)) return null;
        foreach ($v as $x) if (!(is_int($x) || is_float($x)) || !is_finite((float) $x)) return null;
        return $v;
    }

    private function libero(int $k): bool
    {
        // disponibile per una sfida
        return isset($this->client[$k]) && $this->client[$k]['nome'] !== null && $this->client[$k]['partita'] === null;
    }

    private function invitoDi(int $k): ?string
    {
        // invito in sospeso che coinvolge il giocatore
        foreach ($this->inviti as $i => $inv) if ($inv['da'] === $k || $inv['a'] === $k) return $i;
        return null;
    }

    private function messaggio(int $k, string $testo): void
    {
        // smistamento dei messaggi del gioco
        if (!$this->gettone($k)) {
            if ($this->client[$k]['scartati'] > 600) $this->chiudi($k);
            return;
        }
        $m = json_decode($testo, true, 8);
        if (!is_array($m) || !isset($m['t']) || !is_string($m['t'])) return;
        $c = &$this->client[$k];
        switch ($m['t']) {
            case 'ciao':
                $voluto = is_string($m['nome'] ?? null) ? $m['nome'] : '';
                $c['nome'] = ($this->nomeValido($voluto) && !$this->nomeInUso($voluto, $k)) ? $voluto : $this->generaNome();
                $this->json($k, ['t' => 'benvenuto', 'id' => $c['id'], 'nome' => $c['nome']]);
                break;
            case 'nome':
                if ($c['nome'] === null || $c['partita'] !== null || $this->invitoDi($k) !== null) break;
                $c['nome'] = $this->generaNome();
                $this->json($k, ['t' => 'nome', 'nome' => $c['nome']]);
                break;
            case 'stato':
                $stati = ['cartello', 'solo', 'pc', 'rete'];
                $c['stato'] = in_array($m['stato'] ?? '', $stati, true) ? $m['stato'] : 'cartello';
                $c['accetta'] = ($m['accetta'] ?? false) === true;
                $giri = (int) ($m['giri'] ?? 3);
                $c['info'] = [
                    'pista' => $this->parola($m['pista'] ?? null, 'easy'), 'vettura' => $this->parola($m['vettura'] ?? null, 'noel'),
                    'pilota' => $this->parola($m['pilota'] ?? null, 'lady'), 'giri' => in_array($giri, [1, 3, 5], true) ? $giri : 3,
                    'cometa' => ($m['cometa'] ?? true) !== false
                ];
                break;
            case 'elenco':
                $lista = [];
                foreach ($this->client as $j => $o) {
                    if ($j === $k || !$o['stretta'] || !$o['accetta'] || !$this->libero($j) || $o['stato'] === 'rete') continue;
                    $lista[] = ['id' => $o['id'], 'nome' => $o['nome'], 'stato' => $o['stato'], 'pista' => $o['info']['pista'],
                                'vettura' => $o['info']['vettura'], 'pilota' => $o['info']['pilota'], 'occupato' => $this->invitoDi($j) !== null];
                    if (count($lista) >= 40) break;
                }
                $this->json($k, ['t' => 'elenco', 'giocatori' => $lista]);
                break;
            case 'sfida':
                $j = $this->pubblici[(string) ($m['a'] ?? '')] ?? null;
                if ($j === null || $j === $k || !$this->libero($k) || !$this->libero($j) || !$this->client[$j]['accetta'] || $this->client[$j]['stato'] === 'rete') {
                    $this->json($k, ['t' => 'rifiutata', 'motivo' => 'non disponibile', 'nome' => $j !== null ? $this->client[$j]['nome'] : null]);
                    break;
                }
                if ($this->invitoDi($k) !== null || $this->invitoDi($j) !== null) {
                    $this->json($k, ['t' => 'rifiutata', 'motivo' => 'occupato', 'nome' => $this->client[$j]['nome']]);
                    break;
                }
                $c['info']['vettura'] = $this->parola($m['vettura'] ?? null, $c['info']['vettura']);
                $c['info']['pilota'] = $this->parola($m['pilota'] ?? null, $c['info']['pilota']);
                $i = bin2hex(random_bytes(6));
                $this->inviti[$i] = ['da' => $k, 'a' => $j, 'scade' => microtime(true) + self::SECONDI_INVITO + self::MARGINE_INVITO];
                $this->json($j, ['t' => 'invito', 'invito' => $i, 'secondi' => self::SECONDI_INVITO,
                                 'da' => ['nome' => $c['nome'], 'vettura' => $c['info']['vettura'], 'pilota' => $c['info']['pilota']]]);
                $this->json($k, ['t' => 'sfidaInviata', 'invito' => $i, 'nome' => $this->client[$j]['nome'], 'secondi' => self::SECONDI_INVITO]);
                break;
            case 'risposta':
                $i = (string) ($m['invito'] ?? '');
                $inv = $this->inviti[$i] ?? null;
                if ($inv === null || $inv['a'] !== $k) break;
                unset($this->inviti[$i]);
                $da = $inv['da'];
                $si = ($m['si'] ?? false) === true;
                if ($si && microtime(true) <= $inv['scade'] && $this->libero($da) && $this->libero($k)) $this->creaPartita($k, $da);
                else {
                    $this->json($da, ['t' => 'rifiutata', 'motivo' => $si ? 'tempo' : 'no', 'nome' => $c['nome']]);
                    $this->json($k, ['t' => 'invitoChiuso', 'invito' => $i]);
                }
                break;
            case 'pronto':
                $p = $c['partita'];
                if ($p === null || !isset($this->partite[$p])) break;
                $this->partite[$p]['pronti'][$k] = true;
                if (count($this->partite[$p]['pronti']) === 2 && !$this->partite[$p]['avviata']) {
                    $this->partite[$p]['avviata'] = true;
                    foreach ([$this->partite[$p]['host'], $this->partite[$p]['ospite']] as $x) $this->json($x, ['t' => 'via', 'partita' => $p]);
                }
                break;
            case 's':
                $d = $this->numeri($m['d'] ?? null, 32);
                if ($d !== null && ($j = $this->compagno($k)) !== null) $this->json($j, ['t' => 's', 'd' => $d]);
                break;
            case 'giro':
                $tempi = $this->numeri($m['tempi'] ?? null, 12);
                if ($tempi !== null && ($j = $this->compagno($k)) !== null) $this->json($j, ['t' => 'giro', 'tempi' => $tempi]);
                break;
            case 'cometa':
                $p = $c['partita'];
                if ($p === null || !isset($this->partite[$p]) || $this->partite[$p]['host'] !== $k || strlen($testo) > 16000) break;
                if (!is_array($m['ev'] ?? null)) break;
                $this->json($this->partite[$p]['ospite'], ['t' => 'cometa', 'ev' => $m['ev']]);
                break;
            case 'presa':
                $p = $c['partita'];
                $id = $m['id'] ?? null;
                if ($p === null || !isset($this->partite[$p]) || !is_int($id) || $id < 0 || $id > 100000) break;
                if (isset($this->partite[$p]['prese'][$id])) break;
                $ruolo = $this->partite[$p]['host'] === $k ? 'host' : 'ospite';
                $this->partite[$p]['prese'][$id] = $ruolo;
                foreach ([$this->partite[$p]['host'], $this->partite[$p]['ospite']] as $x) $this->json($x, ['t' => 'preso', 'id' => $id, 'chi' => $ruolo]);
                break;
            case 'esci':
                if ($c['partita'] !== null) $this->chiudiPartita($c['partita'], $k);
                break;
            case 'p':
                $this->json($k, ['t' => 'p']);
                break;
        }
    }

    private function compagno(int $k): ?int
    {
        // l'altro giocatore della partita
        $p = $this->client[$k]['partita'] ?? null;
        if ($p === null || !isset($this->partite[$p])) return null;
        $x = $this->partite[$p]['host'] === $k ? $this->partite[$p]['ospite'] : $this->partite[$p]['host'];
        return isset($this->client[$x]) ? $x : null;
    }

    private function creaPartita(int $host, int $ospite): void
    {
        // pista, giri e cometa di chi stava gia' giocando; ciascuno riceve vettura, pilota e nome dell'altro
        $p = bin2hex(random_bytes(6));
        $h = $this->client[$host];
        $o = $this->client[$ospite];
        $this->partite[$p] = ['host' => $host, 'ospite' => $ospite, 'pronti' => [], 'prese' => [], 'avviata' => false, 'creata' => microtime(true)];
        $this->client[$host]['partita'] = $p;
        $this->client[$ospite]['partita'] = $p;
        $comune = ['t' => 'partita', 'partita' => $p, 'pista' => $h['info']['pista'], 'giri' => $h['info']['giri'], 'cometa' => $h['info']['cometa']];
        $this->json($host, $comune + ['ruolo' => 'host', 'avversario' => ['nome' => $o['nome'], 'vettura' => $o['info']['vettura'], 'pilota' => $o['info']['pilota']]]);
        $this->json($ospite, $comune + ['ruolo' => 'ospite', 'avversario' => ['nome' => $h['nome'], 'vettura' => $h['info']['vettura'], 'pilota' => $h['info']['pilota']]]);
        $this->registro('partita avviata (' . count($this->partite) . ' in corso)');
    }

    private function chiudiPartita(string $p, int $chi): void
    {
        // uscita di un giocatore: l'altro viene avvisato
        if (!isset($this->partite[$p])) return;
        $pa = $this->partite[$p];
        unset($this->partite[$p]);
        foreach ([$pa['host'], $pa['ospite']] as $x) {
            if (!isset($this->client[$x])) continue;
            $this->client[$x]['partita'] = null;
            if ($x !== $chi) $this->json($x, ['t' => 'abbandono']);
        }
    }

    private function scadenze(float $ora): void
    {
        // inviti senza risposta, partite mai partite, connessioni mute
        foreach ($this->inviti as $i => $inv) {
            if ($ora <= $inv['scade']) continue;
            unset($this->inviti[$i]);
            $this->json($inv['da'], ['t' => 'rifiutata', 'motivo' => 'tempo', 'nome' => $this->client[$inv['a']]['nome'] ?? null]);
            $this->json($inv['a'], ['t' => 'invitoChiuso', 'invito' => $i]);
        }
        foreach ($this->partite as $p => $pa) {
            if ($pa['avviata'] || $ora - $pa['creata'] < self::SECONDI_PREPARAZIONE) continue;
            unset($this->partite[$p]);
            foreach ([$pa['host'], $pa['ospite']] as $x) {
                if (!isset($this->client[$x])) continue;
                $this->client[$x]['partita'] = null;
                $this->json($x, ['t' => 'abbandono']);
            }
        }
        foreach (array_keys($this->client) as $k) {
            if (isset($this->client[$k]) && $ora - $this->client[$k]['visto'] > self::SILENZIO_MASSIMO) $this->chiudi($k);
        }
    }
}

$porta = (int) (getenv('SANTASRACE_PORTA') ?: 8765);
$origini = explode(',', (string) (getenv('SANTASRACE_ORIGINI') ?: 'http://localhost'));
$fileStato = (string) (getenv('SANTASRACE_STATO') ?: '');
(new ServerRete('127.0.0.1:' . $porta, $origini, $fileStato))->avvia();
