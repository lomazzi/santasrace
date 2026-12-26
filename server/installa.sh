#!/bin/bash
# Progettato e redatto da Lomazzi Federico 12/2026
# Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
set -euo pipefail

VERSIONE_INSTALLATORE="1.0"
DOMINIO=""
RADICE=""
PERCORSO="/santasrace"
PORTA=8765
CON_RETE=0
CON_STATISTICHE=0
NUOVA_PASSWORD=0
CARTELLA_STATISTICHE=/var/lib/santasrace-statistiche
FRAMMENTO=/etc/nginx/snippets/santasrace.conf

aiuto() {
    # istruzioni d'uso
    cat <<EOF
installa.sh v${VERSIONE_INSTALLATORE} - Santa's Race sul tuo server (Ubuntu/Debian con nginx)

  sudo bash server/installa.sh --dominio esempio.it --radice /var/www/esempio.it/html [opzioni]

  --dominio D        dominio pubblico del sito, senza https:// (serve per le sfide e le statistiche)
  --radice R         cartella pubblicata da nginx per quel dominio (la sua "root")
  --percorso P       indirizzo del gioco nel sito (predefinito /santasrace)
  --rete             attiva le sfide in rete uno contro uno (servono PHP 8 da riga di comando e systemd)
  --porta N          porta locale del server delle sfide (predefinita 8765)
  --statistiche      attiva la pagina riservata delle statistiche (servono PHP-FPM 8 e nginx)
  --nuova-password   chiede di nuovo email e password delle statistiche

Senza --rete e --statistiche installa solo il gioco: bastano file statici.
EOF
}

messaggio() {
    # riga di avanzamento uniforme
    printf '%-5s %s\n' "$1" "$2"
}

fallisci() {
    # errore bloccante
    messaggio "ERR" "$1" >&2
    exit 1
}

leggiOpzioni() {
    # argomenti della riga di comando
    while [ $# -gt 0 ]; do
        case "$1" in
            --dominio) DOMINIO="${2:-}"; shift 2 ;;
            --radice) RADICE="${2:-}"; shift 2 ;;
            --percorso) PERCORSO="${2:-}"; shift 2 ;;
            --porta) PORTA="${2:-}"; shift 2 ;;
            --rete) CON_RETE=1; shift ;;
            --statistiche) CON_STATISTICHE=1; shift ;;
            --nuova-password) NUOVA_PASSWORD=1; shift ;;
            -h|--help) aiuto; exit 0 ;;
            *) aiuto; fallisci "opzione sconosciuta: $1" ;;
        esac
    done
    [ "$(id -u)" = 0 ] || fallisci "serve root: rilancia con sudo"
    [[ "$DOMINIO" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || fallisci "dominio mancante o non valido (--dominio esempio.it)"
    [ -n "$RADICE" ] && [ -d "$RADICE" ] || fallisci "cartella --radice inesistente: '$RADICE'"
    RADICE="${RADICE%/}"
    [[ "$PERCORSO" =~ ^(/[a-z0-9_-]+)+$ ]] || fallisci "percorso non valido: usa minuscole, cifre, - e _ (es. /santasrace o /giochi/santasrace)"
    [[ "$PORTA" =~ ^[0-9]+$ ]] && [ "$PORTA" -ge 1024 ] && [ "$PORTA" -le 65535 ] || fallisci "porta non valida"
    command -v nginx >/dev/null || fallisci "nginx non trovato"
    if [ $CON_RETE = 1 ] || [ $CON_STATISTICHE = 1 ]; then
        command -v php >/dev/null || fallisci "PHP da riga di comando non trovato (apt install php-cli)"
        [ "$(php -r 'echo PHP_VERSION_ID;')" -ge 80000 ] || fallisci "serve PHP 8.0 o superiore"
    fi
}

trovaFpm() {
    # socket PHP-FPM gia' usato dai siti nginx, altrimenti il piu' recente installato
    local presa
    presa=$(grep -rhoE 'unix:/run/php/[^; ]+\.sock' /etc/nginx/sites-enabled/ 2>/dev/null | head -1 | sed 's#^unix:##' || true)
    if [ -z "$presa" ]; then presa=$(ls /run/php/php*-fpm.sock 2>/dev/null | sort -V | tail -1 || true); fi
    [ -n "$presa" ] && [ -S "$presa" ] || fallisci "socket PHP-FPM non trovato in /run/php (apt install php-fpm)"
    echo "$presa"
}

utenteFpm() {
    # utente del pool PHP-FPM che ascolta sul socket indicato
    local presa="$1" pool utente=''
    pool=$(grep -lsE "^[[:space:]]*listen[[:space:]]*=[[:space:]]*$presa[[:space:]]*$" /etc/php/*/fpm/pool.d/*.conf | head -1 || true)
    if [ -n "$pool" ]; then utente=$(sed -nE 's/^[[:space:]]*user[[:space:]]*=[[:space:]]*([^[:space:]]+).*/\1/p' "$pool" | head -1); fi
    echo "${utente:-www-data}"
}

copiaGioco() {
    # file statici del gioco nella cartella pubblicata, configurazione del sito compresa
    local sorgente="$1" destinazione="$RADICE$PERCORSO"
    install -d -m 755 "$destinazione"
    cp -r "$sorgente/index.html" "$sorgente/asset" "$destinazione/"
    cp "$sorgente/LICENSE" "$destinazione/LICENSE.txt"
    find "$destinazione" -name '*.md' -delete
    chown -R root:root "$destinazione"
    find "$destinazione" -type d -exec chmod 755 {} +
    find "$destinazione" -type f -exec chmod 644 {} +
    local rete=false statistiche=false
    [ $CON_RETE = 1 ] && rete=true
    [ $CON_STATISTICHE = 1 ] && statistiche=true
    cat > "$destinazione/asset/sito.js" <<EOF
/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 */
window.SANTASRACE_SITO = {
  rete: $rete,
  statistiche: $statistiche
};
EOF
    chmod 644 "$destinazione/asset/sito.js"
    messaggio "OK" "gioco copiato in $destinazione ($(find "$destinazione" -type f | wc -l) file)"
    [ -f "$destinazione/asset/musica/christmas01.mp3" ] || messaggio "INFO" "colonna sonora assente: il gioco funziona lo stesso"
}

installaRete() {
    # server delle sfide come servizio systemd con utente dinamico
    local sorgente="$1" php
    php=$(command -v php)
    php -l "$sorgente/server/rete/ServerRete.php" >/dev/null
    install -d -m 755 /opt/santasrace-rete
    install -m 644 "$sorgente/server/rete/ServerRete.php" /opt/santasrace-rete/ServerRete.php
    sed -e "s#@PHP@#$php#" -e "s#@PORTA@#$PORTA#" -e "s#@ORIGINE@#https://$DOMINIO#" \
        "$sorgente/server/rete/santasrace-rete.service" > /etc/systemd/system/santasrace-rete.service
    systemctl daemon-reload
    systemctl enable santasrace-rete >/dev/null
    systemctl restart santasrace-rete
    sleep 3
    systemctl is-active --quiet santasrace-rete || { journalctl -u santasrace-rete -n 20 --no-pager; fallisci "il server delle sfide non parte"; }
    messaggio "OK" "server delle sfide attivo su 127.0.0.1:$PORTA"
}

chiediAccesso() {
    # email e password delle statistiche; sul disco resta solo l'hash della password
    local email prima seconda
    while true; do
        read -r -p "Email per entrare nelle statistiche: " email
        email=$(printf '%s' "$email" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')
        [[ "$email" =~ ^[^@]+@[^@]+\.[^@]+$ ]] && break
        echo "Email non valida, riprova."
    done
    while true; do
        read -r -s -p "Password (almeno 10 caratteri): " prima; echo
        read -r -s -p "Ripeti la password: " seconda; echo
        [ "$prima" = "$seconda" ] || { echo "Le due password non coincidono, riprova."; continue; }
        [ ${#prima} -ge 10 ] || { echo "Troppo corta, riprova."; continue; }
        break
    done
    printf '%s' "$prima" | EMAIL_ACCESSO="$email" STATO="/run/santasrace-rete/stato.json" php -r '
        $password = stream_get_contents(STDIN);
        $algoritmo = defined("PASSWORD_ARGON2ID") ? PASSWORD_ARGON2ID : PASSWORD_DEFAULT;
        $dati = [
            "email" => (string) getenv("EMAIL_ACCESSO"),
            "hash" => password_hash($password, $algoritmo),
            "chiave" => bin2hex(random_bytes(32)),
            "stato" => (string) getenv("STATO"),
        ];
        $testo = "<?php\n/*\n * Progettato e redatto da Lomazzi Federico 12/2026\n * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE\n */\nreturn " . var_export($dati, true) . ";\n";
        if (file_put_contents($argv[1], $testo) === false) exit(1);
    ' "$CARTELLA_STATISTICHE/accesso.php.nuovo"
    mv -f "$CARTELLA_STATISTICHE/accesso.php.nuovo" "$CARTELLA_STATISTICHE/accesso.php"
}

installaStatistiche() {
    # libreria e dati fuori dalla cartella pubblicata, due soli ingressi PHP accanto al gioco
    local sorgente="$1" utente="$2" web="$RADICE$PERCORSO/statistiche" f
    for f in Statistiche.php index.php evento.php; do php -l "$sorgente/server/statistiche/$f" >/dev/null; done
    install -d -o root -g "$utente" -m 750 "$CARTELLA_STATISTICHE"
    install -d -o "$utente" -g "$utente" -m 770 "$CARTELLA_STATISTICHE/dati"
    install -o root -g "$utente" -m 640 "$sorgente/server/statistiche/Statistiche.php" "$CARTELLA_STATISTICHE/Statistiche.php"
    umask 027
    if [ ! -f "$CARTELLA_STATISTICHE/accesso.php" ] || [ $NUOVA_PASSWORD = 1 ]; then
        chiediAccesso
    else
        messaggio "INFO" "accesso alle statistiche invariato (per cambiarlo: --nuova-password)"
    fi
    umask 022
    chown root:"$utente" "$CARTELLA_STATISTICHE/accesso.php"
    chmod 640 "$CARTELLA_STATISTICHE/accesso.php"
    install -d -m 755 "$web"
    for f in index.php evento.php; do
        sed "s#@BASE@#$CARTELLA_STATISTICHE#g" "$sorgente/server/statistiche/$f" > "$web/$f"
        chmod 644 "$web/$f"
    done
    runuser -u "$utente" -- php -r 'exit(is_writable($argv[1]) && is_readable($argv[2]) ? 0 : 1);' "$CARTELLA_STATISTICHE/dati" "$CARTELLA_STATISTICHE/accesso.php" \
        || fallisci "l'utente $utente non legge accesso.php o non scrive in dati"
    messaggio "OK" "statistiche installate (utente PHP-FPM: $utente, dati in $CARTELLA_STATISTICHE)"
}

scriviFrammento() {
    # frammento nginx composto dalle sole parti attive; se nginx -t fallisce torna quello di prima
    local sorgente="$1" fpm="$2" copia=""
    install -d -m 755 /etc/nginx/snippets
    if [ -f "$FRAMMENTO" ]; then copia="/root/santasrace.conf.$(date +%Y%m%d%H%M%S).bak"; cp -p "$FRAMMENTO" "$copia"; fi
    {
        [ $CON_RETE = 1 ] && cat "$sorgente/server/nginx/rete.conf" && echo
        [ $CON_STATISTICHE = 1 ] && cat "$sorgente/server/nginx/statistiche.conf" && echo
        cat "$sorgente/server/nginx/gioco.conf"
    } | sed -e "s#@PERCORSO@#$PERCORSO#g" -e "s#@PORTA@#$PORTA#g" -e "s#@FPM@#$fpm#g" > "$FRAMMENTO"
    chmod 644 "$FRAMMENTO"
    if ! grep -rqs "snippets/santasrace.conf" /etc/nginx/sites-enabled/; then
        messaggio "AZIONE" "aggiungi nel blocco server (443) di $DOMINIO in /etc/nginx/sites-enabled/ la riga:"
        echo "          include snippets/santasrace.conf;"
        echo "      poi: nginx -t && systemctl reload nginx"
        return
    fi
    if ! nginx -t 2>/tmp/santasrace-nginx.log; then
        cat /tmp/santasrace-nginx.log
        [ -n "$copia" ] && cp -p "$copia" "$FRAMMENTO" && messaggio "ERR" "frammento precedente ripristinato"
        fallisci "nginx -t non supera la verifica"
    fi
    systemctl reload nginx
    messaggio "OK" "nginx ricaricato con $FRAMMENTO"
}

installa() {
    # sequenza completa
    local sorgente fpm="" utente="www-data"
    sorgente=$(cd "$(dirname "$0")/.." && pwd)
    [ -f "$sorgente/asset/pista/gioco/index.html" ] || fallisci "lancia lo script dalla cartella del repository (server/installa.sh)"
    leggiOpzioni "$@"
    if [ $CON_STATISTICHE = 1 ]; then fpm=$(trovaFpm); utente=$(utenteFpm "$fpm"); fi
    copiaGioco "$sorgente"
    [ $CON_RETE = 1 ] && installaRete "$sorgente"
    [ $CON_STATISTICHE = 1 ] && installaStatistiche "$sorgente" "$utente"
    scriviFrammento "$sorgente" "${fpm:-/run/php/php-fpm.sock}"
    messaggio "OK" "gioca su https://$DOMINIO$PERCORSO/"
    [ $CON_STATISTICHE = 1 ] && messaggio "OK" "statistiche su https://$DOMINIO$PERCORSO/statistiche/"
    return 0
}

installa "$@"
